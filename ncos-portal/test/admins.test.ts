import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DEMO_ADMIN, isAdminEmail, parseAdminEmails } from "../src/lib/admins.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

before(freshDb);
after(closeDb);

test("PORTAL_ADMIN_EMAILS is parsed loosely and normalised", () => {
  assert.deepEqual([...parseAdminEmails(" Eli@NCOS.example , b@x.org;c@y.org\nnot-an-email ")], [
    "eli@ncos.example",
    "b@x.org",
    "c@y.org",
  ]);
  assert.equal(parseAdminEmails(undefined).size, 0);
  assert.equal(parseAdminEmails("").size, 0);
});

test("only listed addresses are admins", async () => {
  process.env.PORTAL_ADMIN_EMAILS = "elig@northcoastorthopedics.com";
  assert.equal(await isAdminEmail("ELIG@northcoastorthopedics.com"), true);
  assert.equal(await isAdminEmail("someone@northcoastorthopedics.com"), false);
  assert.equal(await isAdminEmail("elig@northcoastorthopedics.com.evil.com"), false);
  delete process.env.PORTAL_ADMIN_EMAILS;
  assert.equal(await isAdminEmail("elig@northcoastorthopedics.com"), false, "removing the variable removes the admin");
});

test("the sample admin exists only in review mode with sample data", async () => {
  delete process.env.PORTAL_DEMO;
  assert.equal(await isAdminEmail(DEMO_ADMIN.email), false);
  process.env.PORTAL_DEMO = "1";
  assert.equal(await isAdminEmail(DEMO_ADMIN.email), true);
  await sql()`INSERT INTO accounts (id, name) VALUES ('real000000000000000002', 'VA Fargo')`;
  assert.equal(await isAdminEmail(DEMO_ADMIN.email), false, "a real account switches it off");
  delete process.env.PORTAL_DEMO;
});
