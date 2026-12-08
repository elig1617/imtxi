import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { DEMO_ADMIN } from "../src/lib/admins.ts";
import { checkStaffCode, staffCodeEnabled } from "../src/lib/staffcode.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

const ADMIN = "elig@northcoastorthopedics.com";
const CODE = "orange-kayak-ladder-1927";

before(freshDb);
after(closeDb);
beforeEach(async () => {
  await sql()`TRUNCATE access_log`;
  process.env.PORTAL_ADMIN_EMAILS = ADMIN;
  process.env.STAFF_SIGNIN_CODE = CODE;
});

test("off unless the code is set and at least 16 characters", async () => {
  delete process.env.STAFF_SIGNIN_CODE;
  assert.equal(staffCodeEnabled(), false);
  assert.deepEqual(await checkStaffCode(ADMIN, "", "1.1.1.1"), { ok: false, reason: "off" });
  process.env.STAFF_SIGNIN_CODE = "short-code";
  assert.equal(staffCodeEnabled(), false);
  assert.deepEqual(await checkStaffCode(ADMIN, "short-code", "1.1.1.1"), { ok: false, reason: "off" });
});

test("the right admin email and code get in (case-insensitive email, trimmed code)", async () => {
  assert.deepEqual(await checkStaffCode(" ELIG@northcoastorthopedics.com ", ` ${CODE} `, "1.1.1.1"), { ok: true, email: ADMIN });
});

test("customers, the sample admin, and wrong codes are refused and logged", async () => {
  process.env.PORTAL_DEMO = "1";
  for (const [email, code] of [
    ["buyer-a@example.com", CODE],
    [DEMO_ADMIN.email, CODE],
    [ADMIN, CODE + "x"],
    [ADMIN, ""],
  ]) {
    assert.deepEqual(await checkStaffCode(email, code, `2.2.2.${email.length}`), { ok: false, reason: "wrong" }, email);
  }
  delete process.env.PORTAL_DEMO;
  const [{ n }] = await sql()<{ n: number }[]>`SELECT count(*)::int AS n FROM access_log WHERE event = 'staff_code_failed'`;
  assert.equal(n, 4);
});

test("locks an IP after 5 failures, even for the right code", async () => {
  for (let i = 0; i < 5; i++) await checkStaffCode(ADMIN, "nope", "3.3.3.3");
  assert.deepEqual(await checkStaffCode(ADMIN, CODE, "3.3.3.3"), { ok: false, reason: "locked" });
  assert.equal((await checkStaffCode(ADMIN, CODE, "4.4.4.4")).ok, true, "other IPs unaffected");
});

test("locks everyone after 20 failures in an hour", async () => {
  for (let i = 0; i < 20; i++) await checkStaffCode(ADMIN, "nope", `5.5.${i}.1`);
  assert.deepEqual(await checkStaffCode(ADMIN, CODE, "6.6.6.6"), { ok: false, reason: "locked" });
});
