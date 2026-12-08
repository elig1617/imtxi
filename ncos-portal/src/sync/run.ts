/**
 * The sync: SmartSuite → Postgres mirror.
 *
 *  incremental  orders, line items, shipments, contacts changed since the
 *               table's watermark (minus 5 min overlap). Cheap; runs often.
 *  full         every table, every record. Upserts all, then soft-deletes
 *               rows SmartSuite no longer has. Runs nightly.
 *
 * Every run writes a sync_runs row. Runs never overlap (advisory lock).
 */
import { TABLES, type TableSpec } from "../lib/allowlist.ts";
import { sql } from "../lib/db.ts";
import { project, type ProjectedRecord } from "./normalize.ts";
import { configFromEnv, listRecords, RateLimitedError, type SmartSuiteConfig } from "./smartsuite.ts";

export type SyncMode = "incremental" | "full";

export interface SyncOptions {
  mode: SyncMode;
  /** Limit to these tables (default: per mode). */
  tables?: TableSpec["name"][];
  /** Manual verification: only write rows belonging to this SmartSuite account id. */
  accountId?: string;
  config?: SmartSuiteConfig;
  /** Monthly API call ceiling for the portal. Default 12,000 (env SYNC_MONTHLY_CALL_BUDGET). */
  monthlyBudget?: number;
  log?: (msg: string) => void;
}

export interface SyncResult {
  runId: number;
  ok: boolean;
  apiCalls: number;
  upserted: number;
  deleted: number;
  error?: string;
  skipped?: string;
}

/** Tables that change during the day. Accounts and products only sync nightly. */
const INCREMENTAL_TABLES: TableSpec["name"][] = ["contacts", "orders", "line_items", "shipments"];
const OVERLAP_MS = 5 * 60 * 1000;
const LOCK_KEY = 0x4e434f53; // "NCOS"

/** A full pull that returns far fewer rows than we hold is treated as an API fault, not mass deletion. */
const MIN_FULL_RATIO = 0.8;

export async function runSync(opts: SyncOptions): Promise<SyncResult> {
  const db = sql();
  const log = opts.log ?? (() => {});
  const budget = opts.monthlyBudget ?? Number(process.env.SYNC_MONTHLY_CALL_BUDGET ?? 12_000);
  const names = opts.tables ?? (opts.mode === "full" ? TABLES.map((t) => t.name) : INCREMENTAL_TABLES);
  const specs = TABLES.filter((t) => names.includes(t.name));

  const [{ id: runId }] = await db<{ id: number }[]>`
    INSERT INTO sync_runs (mode) VALUES (${opts.accountId ? `${opts.mode}:account` : opts.mode}) RETURNING id::int`;
  const result: SyncResult = { runId, ok: false, apiCalls: 0, upserted: 0, deleted: 0 };

  const finish = async () => {
    await db`
      UPDATE sync_runs SET finished_at = now(), api_calls = ${result.apiCalls},
        rows_upserted = ${result.upserted}, rows_deleted = ${result.deleted},
        ok = ${result.ok}, error = ${result.error ?? result.skipped ?? null}
      WHERE id = ${runId}`;
    return result;
  };

  // Budget guard.
  const [{ used }] = await db<{ used: number }[]>`
    SELECT COALESCE(SUM(api_calls), 0)::int AS used FROM sync_runs
    WHERE started_at >= date_trunc('month', now())`;
  if (used >= budget) {
    result.skipped = `Monthly SmartSuite call budget reached (${used}/${budget}); sync skipped`;
    log(result.skipped);
    return finish();
  }

  // Never overlap.
  const reserved = await db.reserve();
  try {
    const [{ locked }] = await reserved<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
    if (!locked) {
      result.skipped = "Another sync is running; skipped";
      log(result.skipped);
      return finish();
    }
    try {
      const cfg = opts.config ?? configFromEnv();
      for (const spec of specs) {
        await syncTable(spec, opts, cfg, result, log);
      }
      result.ok = true;
    } finally {
      await reserved`SELECT pg_advisory_unlock(${LOCK_KEY})`;
    }
  } catch (e) {
    result.error =
      e instanceof RateLimitedError
        ? `${e.message}. Stopped; will resume next run.`
        : e instanceof Error
          ? e.message
          : String(e);
    log(`Sync failed: ${result.error}`);
  } finally {
    reserved.release();
  }
  return finish();
}

async function syncTable(
  spec: TableSpec,
  opts: SyncOptions,
  cfg: SmartSuiteConfig,
  result: SyncResult,
  log: (m: string) => void,
): Promise<void> {
  const db = sql();
  const full = opts.mode === "full";
  let since: Date | undefined;
  if (!full) {
    const [state] = await db<{ watermark: Date }[]>`SELECT watermark FROM sync_state WHERE table_name = ${spec.name}`;
    if (state) since = new Date(state.watermark.getTime() - OVERLAP_MS);
  }

  const scope = opts.accountId ? await accountScope(spec, opts.accountId) : null;
  const seen = new Set<string>();
  let maxUpdated: Date | null = null;
  let upserted = 0;

  for await (const page of listRecords(cfg, spec.tableId, {
    updatedSince: since,
    onCall: () => result.apiCalls++,
  })) {
    const projected: ProjectedRecord[] = [];
    for (const raw of page) {
      const p = project(spec, raw);
      if (!p) continue;
      seen.add(p.id);
      if (p.updatedAt && (!maxUpdated || p.updatedAt > maxUpdated)) maxUpdated = p.updatedAt;
      if (scope && !scope(p)) continue;
      projected.push(p);
    }
    upserted += await upsert(spec, projected);
  }
  result.upserted += upserted;

  let deleted = 0;
  if (full && !opts.accountId) {
    deleted = await softDeleteMissing(spec, seen);
    result.deleted += deleted;
  }
  if (!opts.accountId && maxUpdated) {
    await db`
      INSERT INTO sync_state (table_name, watermark) VALUES (${spec.name}, ${maxUpdated})
      ON CONFLICT (table_name) DO UPDATE SET watermark = GREATEST(sync_state.watermark, EXCLUDED.watermark)`;
  }
  log(`${spec.name}: ${seen.size} fetched, ${upserted} written, ${deleted} marked deleted`);
}

/** For --account runs: a predicate keeping only rows tied to one account. */
async function accountScope(spec: TableSpec, accountId: string): Promise<(p: ProjectedRecord) => boolean> {
  const db = sql();
  switch (spec.name) {
    case "accounts":
      return (p) => p.id === accountId;
    case "contacts":
      return (p) => Array.isArray(p.row.account_ids) && p.row.account_ids.includes(accountId);
    case "orders":
      return (p) => p.row.account_id === accountId;
    case "line_items":
    case "shipments": {
      const ids = new Set(
        (await db<{ id: string }[]>`SELECT id FROM orders WHERE account_id = ${accountId}`).map((r) => r.id),
      );
      return (p) => typeof p.row.order_id === "string" && ids.has(p.row.order_id);
    }
    case "products":
      return () => true;
  }
}

/** Upsert by SmartSuite record id. Column names come only from the allow-list. */
export async function upsert(spec: TableSpec, records: ProjectedRecord[]): Promise<number> {
  if (records.length === 0) return 0;
  const db = sql();
  const cols = spec.columns.map((c) => c.column);
  const all = ["id", ...cols, "ss_updated_at"];
  const setList = [...cols, "ss_updated_at"].map((c) => `${c} = EXCLUDED.${c}`).join(", ");
  const text =
    `INSERT INTO ${spec.name} (${all.join(", ")}, synced_at, deleted_at) ` +
    `VALUES (${all.map((_, i) => `$${i + 1}`).join(", ")}, now(), NULL) ` +
    `ON CONFLICT (id) DO UPDATE SET ${setList}, synced_at = now(), deleted_at = NULL`;
  await db.begin(async (tx) => {
    for (const r of records) {
      const values = [r.id, ...cols.map((c) => r.row[c] ?? null), r.updatedAt];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.unsafe(text, values as any[]);
    }
  });
  return records.length;
}

async function softDeleteMissing(spec: TableSpec, seen: Set<string>): Promise<number> {
  const db = sql();
  const [{ n }] = await db.unsafe<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM ${spec.name} WHERE deleted_at IS NULL`,
  );
  if (n > 0 && seen.size < n * MIN_FULL_RATIO) {
    throw new Error(
      `${spec.name}: full pull returned ${seen.size} records but the mirror holds ${n}. ` +
        `Refusing to mark ${n - seen.size} rows deleted; check the SmartSuite API.`,
    );
  }
  const rows = await db.unsafe(
    `UPDATE ${spec.name} SET deleted_at = now() WHERE deleted_at IS NULL AND NOT (id = ANY($1::text[])) RETURNING id`,
    [[...seen]],
  );
  return rows.length;
}

/** Latest finished, successful run, for the "data as of" line in the UI. */
export async function lastGoodSync(): Promise<Date | null> {
  const db = sql();
  const [r] = await db<{ finished_at: Date }[]>`
    SELECT finished_at FROM sync_runs WHERE ok AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`;
  return r?.finished_at ?? null;
}
