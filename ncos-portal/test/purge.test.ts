import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { purgeDemo } from "../scripts/purge-demo.ts";
import { DEMO, seedDemo } from "../scripts/seed-demo.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

before(freshDb);
after(closeDb);

const count = async (t: string) => (await sql().unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0].n;

test("purge removes every sample row and leaves real data alone", async () => {
  await seedDemo();
  // Real data synced next to it.
  await sql()`INSERT INTO accounts (id, name) VALUES ('real0000000000000000001', 'VA Fargo')`;
  await sql()`INSERT INTO contacts (id, email, account_ids) VALUES ('realc000000000000000001', 'buyer@va.gov', ARRAY['real0000000000000000001'])`;
  await sql()`INSERT INTO products (id, name) VALUES ('realp000000000000000001', 'REAL-SKU')`;
  await sql()`INSERT INTO orders (id, account_id, po_number) VALUES ('realo000000000000000001', 'real0000000000000000001', '437-REAL')`;
  await sql()`INSERT INTO line_items (id, order_id) VALUES ('reall000000000000000001', 'realo000000000000000001')`;
  await sql()`INSERT INTO shipments (id, order_id) VALUES ('reals000000000000000001', 'realo000000000000000001')`;
  await sql()`INSERT INTO portal_invites (email, invited_by) VALUES ('buyer@va.gov', 'Eli')`;
  await sql()`INSERT INTO sessions (id_hash, email, expires_at) VALUES ('\\x00', ${DEMO.emailA}, now() + interval '1 hour')`;

  const c = await purgeDemo();
  assert.equal(c.accounts, 2);
  assert.equal(c.orders, 6);

  for (const t of ["accounts", "contacts", "products", "orders", "line_items", "shipments", "portal_invites"]) {
    assert.equal(await count(t), 1, `${t} should hold only the real row`);
  }
  const [s] = await sql()<{ revoked: boolean }[]>`SELECT revoked_at IS NOT NULL AS revoked FROM sessions WHERE email = ${DEMO.emailA}`;
  assert.ok(s.revoked, "sample sessions are ended");
  assert.equal((await sql()`SELECT 1 FROM sync_runs WHERE mode = 'demo-seed'`).length, 0);

  const again = await purgeDemo();
  assert.equal(Object.values(again).reduce((a, b) => a + b, 0), 0, "second run finds nothing");
});
