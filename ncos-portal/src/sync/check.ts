/**
 * SmartSuite connection test, for the admin "Test SmartSuite connection" button.
 *
 * Reads the 20 most recently changed records of each portal table, runs it
 * through the same projection the sync uses, and reports only counts and
 * field names. It never returns, logs or stores a record value, and writes
 * nothing except a sync_runs row (so the calls count toward the budget).
 * Safe in review mode: no real order lands in the database.
 */
import { TABLES } from "../lib/allowlist.ts";
import { sql } from "../lib/db.ts";
import { project } from "./normalize.ts";
import { listRecords, RateLimitedError, SmartSuiteError, type SmartSuiteConfig } from "./smartsuite.ts";

export const TEST_PAGE_SIZE = 20;

export interface FieldCheck {
  slug: string;
  column: string;
  /** Records (of those returned) where this field has a usable value. */
  filled: number;
}

export interface TableCheck {
  table: string;
  ok: boolean;
  error?: string;
  returned: number;
  projected: number;
  fields: FieldCheck[];
  /** Allow-listed slugs that are not a key on any returned record: likely a wrong slug. */
  missing: string[];
}

export interface ConnectionTestResult {
  ok: boolean;
  /** Set when the test did not run at all. */
  reason?: string;
  apiCalls: number;
  tables: TableCheck[];
  at: string;
}

function explain(e: unknown, tableId: string): { msg: string; fatal: boolean } {
  if (e instanceof RateLimitedError) return { msg: "SmartSuite rate limit hit (429). Try again in a few minutes.", fatal: true };
  if (e instanceof SmartSuiteError) {
    if (e.status === 401 || e.status === 403)
      return { msg: `SmartSuite refused the key (HTTP ${e.status}). Check SMARTSUITE_API_KEY and the workspace id.`, fatal: true };
    if (e.status === 404) return { msg: `Table ${tableId} not found (HTTP 404). The table id or URL is wrong.`, fatal: false };
    return { msg: `SmartSuite answered HTTP ${e.status}.`, fatal: false };
  }
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError"))
    return { msg: "SmartSuite did not answer within 20 seconds.", fatal: false };
  // Do not echo arbitrary messages: they could quote a response body.
  return { msg: `Unexpected error (${e instanceof Error ? e.name : "unknown"}).`, fatal: false };
}

export async function testConnection(
  opts: { config?: SmartSuiteConfig; monthlyBudget?: number } = {},
): Promise<ConnectionTestResult> {
  const at = new Date().toISOString();
  const result: ConnectionTestResult = { ok: false, apiCalls: 0, tables: [], at };

  let cfg = opts.config;
  if (!cfg) {
    const apiKey = process.env.SMARTSUITE_API_KEY;
    const workspaceId = process.env.SMARTSUITE_WORKSPACE_ID;
    if (!apiKey) return { ...result, reason: "SMARTSUITE_API_KEY is not set in Netlify (or the site was not redeployed after adding it)." };
    if (!workspaceId) return { ...result, reason: "SMARTSUITE_WORKSPACE_ID is not set in Netlify." };
    cfg = { apiKey, workspaceId, baseUrl: process.env.SMARTSUITE_BASE_URL };
  }

  const db = sql();
  const budget = opts.monthlyBudget ?? Number(process.env.SYNC_MONTHLY_CALL_BUDGET ?? 12_000);
  const [{ used, recent }] = await db<{ used: number; recent: number }[]>`
    SELECT COALESCE(SUM(api_calls) FILTER (WHERE started_at >= date_trunc('month', now())), 0)::int AS used,
           count(*) FILTER (WHERE mode = 'connection-test' AND started_at > now() - interval '60 seconds')::int AS recent
    FROM sync_runs`;
  if (used >= budget) return { ...result, reason: `Monthly SmartSuite call budget reached (${used}/${budget}).` };
  if (recent > 0) return { ...result, reason: "A test ran less than a minute ago. Wait a moment and try again." };

  const [{ id: runId }] = await db<{ id: number }[]>`INSERT INTO sync_runs (mode) VALUES ('connection-test') RETURNING id::int`;

  // Peek at the response shape without keeping the body.
  const baseFetch = cfg.fetchImpl ?? fetch;
  let shapeOk = true;
  const testCfg: SmartSuiteConfig = {
    ...cfg,
    pageDelayMs: 0,
    fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
      const res = await baseFetch(url, init);
      if (res.ok) {
        try {
          const j = (await res.clone().json()) as { items?: unknown };
          shapeOk = Array.isArray(j?.items);
        } catch {
          shapeOk = false;
        }
      }
      return res;
    }) as typeof fetch,
  };

  for (const spec of TABLES) {
    const check: TableCheck = { table: spec.name, ok: false, returned: 0, projected: 0, fields: [], missing: [] };
    const filled = new Map(spec.columns.map((c) => [c.slug, 0]));
    const seenKeys = new Set<string>();
    shapeOk = true;
    try {
      for await (const page of listRecords(testCfg, spec.tableId, {
        pageSize: TEST_PAGE_SIZE,
        newestFirst: true,
        onCall: () => result.apiCalls++,
      })) {
        for (const raw of page) {
          check.returned++;
          if (raw && typeof raw === "object") for (const k of Object.keys(raw)) seenKeys.add(k);
          const p = project(spec, raw);
          if (!p) continue;
          check.projected++;
          for (const c of spec.columns) {
            const v = p.row[c.column];
            if (v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) {
              filled.set(c.slug, (filled.get(c.slug) ?? 0) + 1);
            }
          }
        }
        break; // first page only
      }
      if (!shapeOk) {
        check.error = "SmartSuite answered, but not with the expected { items: [...] } shape.";
      } else {
        check.ok = true;
      }
      check.fields = spec.columns.map((c) => ({ slug: c.slug, column: c.column, filled: filled.get(c.slug) ?? 0 }));
      check.missing = check.returned > 0 ? spec.columns.map((c) => c.slug).filter((s) => !seenKeys.has(s)) : [];
      result.tables.push(check);
    } catch (e) {
      const { msg, fatal } = explain(e, spec.tableId);
      check.error = msg;
      result.tables.push(check);
      if (fatal) break;
    }
  }

  result.ok = result.tables.length === TABLES.length && result.tables.every((t) => t.ok);
  const firstError = result.tables.find((t) => t.error);
  await db`
    UPDATE sync_runs SET finished_at = now(), api_calls = ${result.apiCalls}, ok = ${result.ok},
      error = ${firstError ? `${firstError.table}: ${firstError.error}` : null}
    WHERE id = ${runId}`;
  return result;
}
