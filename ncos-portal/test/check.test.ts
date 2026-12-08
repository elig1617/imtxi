import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { TABLES } from "../src/lib/allowlist.ts";
import { testConnection } from "../src/sync/check.ts";
import type { SmartSuiteConfig } from "../src/sync/smartsuite.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

const CARD = "4111111111111111";
const VETERAN = "VETERANLASTNAME";
const ADDR = "123 VETERAN HOME RD";
const PO = "437-SECRETPO";

function records(tableId: string): Record<string, unknown>[] {
  const t = TABLES.find((x) => x.tableId === tableId)!;
  const poison = { s64fce1a82: `${CARD} 12/29`, s2a8cc793d: VETERAN, srcvaddr: ADDR, description: VETERAN };
  const base: Record<string, unknown> = { id: `${t.name.replace("_", "")}0000000000000001`, last_updated: { on: "2026-12-07T00:00:00Z" }, ...poison };
  // Every allow-listed slug present; orders carry a real-looking PO.
  for (const c of t.columns) base[c.slug] = null;
  if (t.name === "orders") base.title = PO;
  if (t.name === "products") base.title = "SKU-1";
  // One slug missing entirely on shipments, to check "missing" detection.
  if (t.name === "shipments") delete base.supsstat;
  return [base, { ...base, id: `${t.name.replace("_", "")}0000000000000002` }];
}

function cfg(opts: { status?: number; calls?: string[]; badShape?: boolean } = {}): SmartSuiteConfig {
  return {
    apiKey: "test",
    workspaceId: "ws",
    fetchImpl: (async (url: string) => {
      opts.calls?.push(String(url));
      if (opts.status) return new Response("{}", { status: opts.status });
      const tableId = String(url).match(/applications\/([^/]+)\//)![1];
      const body = opts.badShape ? { records: records(tableId) } : { items: records(tableId), total: 999 };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch,
  };
}

before(freshDb);
after(closeDb);
beforeEach(async () => {
  await sql()`TRUNCATE sync_runs`;
});

test("reads one page per table and reports counts, never values", async () => {
  const calls: string[] = [];
  const r = await testConnection({ config: cfg({ calls }) });
  assert.equal(r.ok, true);
  assert.equal(r.apiCalls, TABLES.length, "one call per table, even though total says 999");
  assert.equal(calls.length, TABLES.length);
  assert.ok(calls.every((u) => u.includes("limit=20")));
  const orders = r.tables.find((t) => t.table === "orders")!;
  assert.equal(orders.returned, 2);
  assert.equal(orders.fields.find((f) => f.column === "po_number")!.filled, 2);
  assert.deepEqual(r.tables.find((t) => t.table === "shipments")!.missing, ["supsstat"]);
  const text = JSON.stringify(r);
  for (const secret of [CARD, VETERAN, ADDR, PO, "SKU-1"]) assert.ok(!text.includes(secret), `leaked ${secret}`);
});

test("nothing but one sync_runs row is written", async () => {
  await testConnection({ config: cfg() });
  const runs = await sql()<{ mode: string; api_calls: number; ok: boolean }[]>`SELECT mode, api_calls, ok FROM sync_runs`;
  assert.deepEqual(runs.map((x) => ({ ...x })), [{ mode: "connection-test", api_calls: TABLES.length, ok: true }]);
  for (const t of TABLES) {
    const [{ n }] = await sql().unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t.name}`);
    assert.equal(n, 0, `${t.name} must stay empty`);
  }
});

test("a refused key stops at the first table with a clear message", async () => {
  const calls: string[] = [];
  const r = await testConnection({ config: cfg({ status: 401, calls }) });
  assert.equal(r.ok, false);
  assert.equal(calls.length, 1);
  assert.match(r.tables[0].error!, /refused the key/);
  const [run] = await sql()<{ ok: boolean; error: string }[]>`SELECT ok, error FROM sync_runs`;
  assert.equal(run.ok, false);
  assert.match(run.error, /refused the key/);
});

test("an unexpected response shape is reported", async () => {
  const r = await testConnection({ config: cfg({ badShape: true }) });
  assert.equal(r.ok, false);
  assert.match(r.tables[0].error!, /expected/);
});

test("no key: nothing is called; a second test within a minute is refused", async () => {
  const saved = process.env.SMARTSUITE_API_KEY;
  delete process.env.SMARTSUITE_API_KEY;
  const r = await testConnection();
  assert.match(r.reason!, /SMARTSUITE_API_KEY is not set/);
  assert.equal(r.apiCalls, 0);
  if (saved) process.env.SMARTSUITE_API_KEY = saved;

  await testConnection({ config: cfg() });
  const again = await testConnection({ config: cfg() });
  assert.match(again.reason!, /less than a minute/);
});

test("respects the monthly budget", async () => {
  await sql()`INSERT INTO sync_runs (mode, api_calls, finished_at, ok) VALUES ('full', 50, now(), true)`;
  const r = await testConnection({ config: cfg(), monthlyBudget: 50 });
  assert.match(r.reason!, /budget reached/);
});
