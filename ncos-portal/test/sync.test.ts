import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { TABLES } from "../src/lib/allowlist.ts";
import type { SmartSuiteConfig } from "../src/sync/smartsuite.ts";
import { runSync } from "../src/sync/run.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

const CARD = "4111111111111111";
const VETERAN = "VETERANLASTNAME";
const ADDR = "123 VETERAN HOME RD";

const ACCT = "a00000000000000000000001";
const ORDER = "o00000000000000000000001";

/** Fake SmartSuite: every record carries poison fields next to the allowed ones. */
function poisoned(tableId: string): Record<string, unknown>[] {
  const poison = {
    s64fce1a82: `${CARD} 12/29 123`,
    sb3b739f73: [`${CARD} 01/30 999`],
    s65b776d6a: [{ handle: "fax.pdf", url: `https://files/${CARD}` }],
    s2a8cc793d: VETERAN,
    sd5de4ba24: { location_address: ADDR },
    s111afe6ff: VETERAN,
    sdd3eb70a4: `notes about ${VETERAN}`,
    srcvattn: VETERAN,
    srcvaddr: ADDR,
    s985318ed0: [{ number: "+1 555 0100" }],
    title_extra: VETERAN,
    description: VETERAN,
  };
  const updated = { on: "2026-12-07T16:50:12Z" };
  const t = TABLES.find((x) => x.tableId === tableId)!;
  switch (t.name) {
    case "accounts":
      return [{ id: ACCT, last_updated: updated, title: "VA Test", sb2853a17d: "IwXDZ", ...poison }];
    case "contacts":
      return [{ id: "c00000000000000000000001", last_updated: updated, title: VETERAN, s8f35d7ab7: "Buyer@Example.com", s7b2a28d80: [ACCT], ...poison }];
    case "products":
      return [{ id: "p00000000000000000000001", last_updated: updated, title: "SKU1", ...poison }];
    case "orders":
      return [{
        id: ORDER, last_updated: updated, title: "437-T1", s785686927: [ACCT],
        s68ccf6b73: { date: "2026-11-10T00:00:00Z" }, status: { value: "8hY9B" }, sdaee4b6d7: 68.22,
        seb6502a07: [{ value: "complete" }], strknums: ["1Z999"], ...poison,
      }];
    case "line_items":
      return [{ id: "l00000000000000000000001", last_updated: updated, sqlrcc4d: [ORDER], s1b0921be6: ["p00000000000000000000001"], sd25ee72b5: 2, sdceea8739: "24.81", ...poison }];
    case "shipments":
      return [{ id: "s00000000000000000000001", last_updated: updated, title: "1Z999", scorder: [ORDER], scarrier: "ups", ...poison }];
  }
}

function fakeConfig(opts: { status?: number; items?: (tableId: string) => unknown[]; calls?: string[] } = {}): SmartSuiteConfig {
  return {
    apiKey: "test",
    workspaceId: "ws",
    pageDelayMs: 0,
    backoffBaseMs: 1,
    fetchImpl: (async (url: string, init: RequestInit) => {
      const tableId = String(url).match(/applications\/([^/]+)\//)![1];
      opts.calls?.push(`${tableId} ${init.body}`);
      if (opts.status) return new Response("{}", { status: opts.status });
      const items = (opts.items ?? poisoned)(tableId);
      return new Response(JSON.stringify({ items, total: items.length }), { status: 200 });
    }) as typeof fetch,
  };
}

async function wholeDatabaseText(): Promise<string> {
  const out: string[] = [];
  for (const t of [...TABLES.map((x) => x.name), "sync_runs", "sync_state"]) {
    const rows = await sql().unsafe(`SELECT * FROM ${t}`);
    out.push(JSON.stringify(rows));
  }
  return out.join("\n");
}

before(freshDb);
after(closeDb);
beforeEach(async () => {
  await sql().unsafe(`TRUNCATE accounts, contacts, products, orders, line_items, shipments, sync_runs, sync_state`);
});

test("full sync stores allowed fields and NOTHING from forbidden ones", async () => {
  const r = await runSync({ mode: "full", config: fakeConfig() });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.upserted, 6);
  const [o] = await sql()`SELECT po_number, account_id, total::text, payment_statuses, order_status, order_date::text FROM orders`;
  assert.deepEqual(
    { ...o },
    { po_number: "437-T1", account_id: ACCT, total: "68.22", payment_statuses: ["complete"], order_status: "8hY9B", order_date: "2026-11-10" },
  );
  const [c] = await sql()`SELECT email, account_ids FROM contacts`;
  assert.equal(c.email, "buyer@example.com");

  const text = await wholeDatabaseText();
  assert.ok(!text.includes(CARD), "card number reached the database");
  assert.ok(!text.includes(VETERAN), "veteran name reached the database");
  assert.ok(!text.includes(ADDR), "home address reached the database");
  assert.ok(!text.includes("fax.pdf"), "attachment reached the database");
});

test("sync_runs records the run and watermarks advance", async () => {
  const r = await runSync({ mode: "full", config: fakeConfig() });
  const [run] = await sql()`SELECT ok, api_calls, rows_upserted, finished_at FROM sync_runs WHERE id = ${r.runId}`;
  assert.equal(run.ok, true);
  assert.equal(run.api_calls, 6);
  assert.ok(run.finished_at);
  const states = await sql()`SELECT table_name FROM sync_state`;
  assert.equal(states.length, 6);
});

test("incremental sync touches only the busy tables and filters by watermark", async () => {
  await runSync({ mode: "full", config: fakeConfig() });
  const calls: string[] = [];
  const r = await runSync({ mode: "incremental", config: fakeConfig({ calls }) });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 4); // contacts, orders, line_items, shipments
  for (const c of calls) assert.match(c, /"last_updated".*"is_on_or_after".*"2026-12-07"/);
});

test("429s back off, then stop the run with an error (no tight loop)", async () => {
  const r = await runSync({ mode: "incremental", config: fakeConfig({ status: 429 }) });
  assert.equal(r.ok, false);
  assert.match(r.error!, /rate limit/i);
  assert.equal(r.apiCalls, 3);
  const [run] = await sql()`SELECT ok, error FROM sync_runs WHERE id = ${r.runId}`;
  assert.equal(run.ok, false);
});

test("full reconcile soft-deletes missing rows, but refuses on a suspiciously small pull", async () => {
  await runSync({ mode: "full", config: fakeConfig() });
  // Second order appears, then vanishes.
  const two = (tableId: string) => {
    const base = poisoned(tableId);
    const t = TABLES.find((x) => x.tableId === tableId)!;
    if (t.name !== "orders") return base;
    return [...base, ...Array.from({ length: 9 }, (_, i) => ({ ...base[0], id: `o0000000000000000000010${i}`, title: `PO-${i}` }))];
  };
  await runSync({ mode: "full", config: fakeConfig({ items: two }) });
  assert.equal((await sql()`SELECT count(*)::int n FROM orders WHERE deleted_at IS NULL`)[0].n, 10);

  // One of ten disappears: fine, marked deleted.
  const nine = (tableId: string) => {
    const all = two(tableId);
    return TABLES.find((x) => x.tableId === tableId)!.name === "orders" ? all.slice(0, 9) : all;
  };
  const r1 = await runSync({ mode: "full", config: fakeConfig({ items: nine }) });
  assert.equal(r1.ok, true);
  assert.equal((await sql()`SELECT count(*)::int n FROM orders WHERE deleted_at IS NOT NULL`)[0].n, 1);

  // API suddenly returns 1 of 9: refuse, delete nothing.
  const r2 = await runSync({ mode: "full", config: fakeConfig() });
  assert.equal(r2.ok, false);
  assert.match(r2.error!, /Refusing to mark/);
  assert.equal((await sql()`SELECT count(*)::int n FROM orders WHERE deleted_at IS NOT NULL`)[0].n, 1);
});

test("monthly budget stops the sync before any call", async () => {
  await sql()`INSERT INTO sync_runs (mode, api_calls, ok, finished_at) VALUES ('full', 50, true, now())`;
  const calls: string[] = [];
  const r = await runSync({ mode: "incremental", config: fakeConfig({ calls }), monthlyBudget: 40 });
  assert.equal(calls.length, 0);
  assert.match(r.skipped!, /budget/);
});

test("--account keeps only that account's rows", async () => {
  const other = "a00000000000000000000002";
  const mixed = (tableId: string) => {
    const base = poisoned(tableId);
    if (TABLES.find((x) => x.tableId === tableId)!.name !== "orders") return base;
    return [...base, { ...base[0], id: "o00000000000000000000099", title: "OTHER-1", s785686927: [other] }];
  };
  const r = await runSync({ mode: "full", accountId: ACCT, config: fakeConfig({ items: mixed }) });
  assert.equal(r.ok, true, r.error);
  const pos = (await sql()`SELECT po_number FROM orders`).map((x) => x.po_number);
  assert.deepEqual(pos, ["437-T1"]);
});
