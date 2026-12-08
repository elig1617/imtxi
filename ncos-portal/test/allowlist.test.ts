import assert from "node:assert/strict";
import { test } from "node:test";
import { assertAllowlistSafe, FORBIDDEN, TABLES, type TableSpec } from "../src/lib/allowlist.ts";

test("no allow-list contains a forbidden field", () => {
  for (const t of TABLES) for (const c of t.columns) assert.ok(!FORBIDDEN.has(c.slug), `${t.name}.${c.slug}`);
});

test("the card fields named in the plan are forbidden", () => {
  for (const slug of ["s64fce1a82", "sb3b739f73", "s65b776d6a"]) assert.ok(FORBIDDEN.has(slug), slug);
});

test("veteran-identifying ship-to fields are forbidden", () => {
  for (const slug of ["s2a8cc793d", "sd5de4ba24", "s111afe6ff", "srcvattn", "srcvaddr", "srcvphone", "sshipto"]) {
    assert.ok(FORBIDDEN.has(slug), slug);
  }
});

test("the broken 'Tracking Numbers' lookup is not used", () => {
  for (const t of TABLES) assert.ok(!t.columns.some((c) => c.slug === "sf413e9d56"));
});

test("adding a forbidden field makes the guard throw", () => {
  const bad: TableSpec = {
    name: "orders",
    tableId: "x",
    columns: [{ slug: "s64fce1a82", column: "cc", type: "text" }],
  };
  assert.throws(() => assertAllowlistSafe([bad]), /forbidden field s64fce1a82/);
});

test("contacts carry only email and account links", () => {
  const c = TABLES.find((t) => t.name === "contacts")!;
  assert.deepEqual(c.columns.map((x) => x.slug).sort(), ["s7b2a28d80", "s8f35d7ab7"]);
});
