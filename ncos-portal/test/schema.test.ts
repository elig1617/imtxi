import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { FORBIDDEN, TABLES } from "../src/lib/allowlist.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

const BOOKKEEPING = ["id", "ss_updated_at", "synced_at", "deleted_at"];

before(freshDb);
after(closeDb);

test("mirror tables have exactly the allow-listed columns", async () => {
  for (const t of TABLES) {
    const cols = (
      await sql()<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${t.name}`
    ).map((r) => r.column_name);
    const want = [...BOOKKEEPING, ...t.columns.map((c) => c.column)].sort();
    assert.deepEqual(cols.sort(), want, `table ${t.name} drifted from the allow-list`);
  }
});

test("no column anywhere is named after a forbidden slug", async () => {
  const cols = await sql()<{ column_name: string }[]>`
    SELECT column_name FROM information_schema.columns WHERE table_schema = 'public'`;
  for (const { column_name } of cols) assert.ok(!FORBIDDEN.has(column_name), column_name);
});
