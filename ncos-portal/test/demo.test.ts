import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { demoAllowed } from "../src/lib/demo.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

before(freshDb);
after(closeDb);

test("review sign-in needs the flag", async () => {
  delete process.env.PORTAL_DEMO;
  assert.equal(await demoAllowed(), false);
  process.env.PORTAL_DEMO = "true"; // only exactly "1" counts
  assert.equal(await demoAllowed(), false);
  process.env.PORTAL_DEMO = "1";
  assert.equal(await demoAllowed(), true);
});

test("review sign-in switches itself off once a real account exists", async () => {
  process.env.PORTAL_DEMO = "1";
  await sql()`INSERT INTO accounts (id, name) VALUES ('sample00000000000000001', 'Sample VA Medical Center')`;
  assert.equal(await demoAllowed(), true);
  await sql()`INSERT INTO accounts (id, name) VALUES ('real000000000000000001', 'VA Fargo')`;
  assert.equal(await demoAllowed(), false);
  await sql()`UPDATE accounts SET name = NULL WHERE id = 'real000000000000000001'`;
  assert.equal(await demoAllowed(), false, "an unnamed account also counts as real");
  delete process.env.PORTAL_DEMO;
});
