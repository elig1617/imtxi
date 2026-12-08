/**
 * Admin area: only PORTAL_ADMIN_EMAILS (and, in review mode, the sample
 * admin) get in; everyone else gets the same 404 as a page that does not exist.
 *
 * Needs the server started with PORTAL_DEMO=1 and
 * PORTAL_ADMIN_EMAILS=elig@northcoastorthopedics.com (see README).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { DEMO } from "../scripts/seed-demo.ts";
import { sql } from "../src/lib/db.ts";
import { hashSecret, newSecret } from "../src/lib/tokens.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN = "elig@northcoastorthopedics.com";
const ADMIN_PATHS = ["/admin", "/admin/accounts", "/admin/access", "/admin/audit"];
type Browser = import("playwright").Browser;
let browser: Browser;

async function mintToken(email: string): Promise<string> {
  const t = newSecret();
  await sql()`INSERT INTO login_tokens (token_hash, email, expires_at)
    VALUES (${hashSecret(t)}, ${email}, now() + interval '15 minutes')`;
  return t;
}

async function signIn(email: string, lands: RegExp) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/auth/verify?token=${await mintToken(email)}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(lands);
  return { ctx, page };
}

async function cookieHeader(ctx: import("playwright").BrowserContext): Promise<string> {
  return (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
}

const orderId = async (po: string) => (await sql()<{ id: string }[]>`SELECT id FROM orders WHERE po_number = ${po}`)[0].id;

before(async () => {
  await sql()`UPDATE portal_invites SET revoked_at = NULL`;
  browser = await chromium.launch();
});
after(async () => {
  await sql()`UPDATE portal_invites SET revoked_at = NULL`;
  await browser?.close();
  await sql().end();
});

test("anonymous visitors get a plain 404 on every admin URL", async () => {
  for (const p of [...ADMIN_PATHS, `/admin/accounts/${DEMO.accountA}`]) {
    const res = await fetch(BASE + p, { redirect: "manual" });
    assert.equal(res.status, 404, p);
  }
});

test("a signed-in customer gets the same 404, and it is logged", async () => {
  const { ctx } = await signIn(DEMO.emailA, /\/orders$/);
  const cookie = await cookieHeader(ctx);
  for (const p of [...ADMIN_PATHS, `/admin/accounts/${DEMO.accountB}`]) {
    const res = await fetch(BASE + p, { headers: { cookie }, redirect: "manual" });
    assert.equal(res.status, 404, p);
    const html = await res.text();
    assert.ok(!html.includes("CLINIC-5001"), `LEAK on ${p}`);
  }
  const [{ n }] = await sql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM access_log WHERE email = ${DEMO.emailA} AND event = 'admin_denied'`;
  assert.ok(n >= 1);
  await ctx.close();
});

test("the admin signs in with a normal link, without being a Contact, and lands on /admin", async () => {
  const [c] = await sql()`SELECT 1 FROM contacts WHERE email = ${ADMIN}`;
  assert.equal(c, undefined, "the admin is not a SmartSuite Contact");
  const { ctx, page } = await signIn(ADMIN, /\/admin$/);
  assert.ok(await page.getByRole("heading", { name: "Sync health" }).isVisible());
  assert.ok(await page.getByText("API calls this month").isVisible());
  // Not a customer: /orders sends them back to the admin area.
  await page.goto(`${BASE}/orders`);
  assert.match(page.url(), /\/admin$/);
  // No key values on the page, only presence.
  const html = await page.content();
  assert.ok(!/SMARTSUITE_API_KEY=|Token [A-Za-z0-9]{20,}/.test(html));
  await ctx.close();
});

test("the admin sees any account's orders, exactly as that customer does", async () => {
  const { ctx, page } = await signIn(ADMIN, /\/admin$/);
  await page.goto(`${BASE}/admin/accounts`);
  await page.getByRole("link", { name: "Sample Private Clinic" }).click();
  await page.waitForURL(new RegExp(`/admin/accounts/${DEMO.accountB}$`));
  let t = await page.locator("main").innerText();
  assert.ok(t.includes("CLINIC-5001") && t.includes("CLINIC-5002"));
  assert.ok(!t.includes("999-D10001"), "account B's view must not show A's orders");
  assert.ok(t.includes(DEMO.emailB));

  await page.getByRole("link", { name: "CLINIC-5001" }).click();
  await page.waitForURL(/\/orders\/[A-Za-z0-9]+$/);
  t = await page.locator("main").innerText();
  assert.ok(t.includes("PO CLINIC-5001") && t.includes("777700000000"));

  // An order of A under B's URL is a 404: the customer view is scoped like the customer.
  const res = await fetch(`${BASE}/admin/accounts/${DEMO.accountB}/orders/${await orderId("999-D10001")}`, {
    headers: { cookie: await cookieHeader(ctx) },
    redirect: "manual",
  });
  assert.equal(res.status, 404);
  await ctx.close();
});

test("revoking from the admin page signs the customer out at once; restoring lets them back", async () => {
  const customer = await signIn(DEMO.emailA, /\/orders$/);
  const admin = await signIn(ADMIN, /\/admin$/);
  await admin.page.goto(`${BASE}/admin/access`);
  await admin.page.getByRole("button", { name: `Revoke ${DEMO.emailA}` }).click();
  await admin.page.waitForURL(/done=/);
  assert.ok(await admin.page.getByText(`Revoked ${DEMO.emailA}`).isVisible());

  await customer.page.goto(`${BASE}/orders`);
  assert.match(customer.page.url(), /\/login$/, "revoked customer is out on the next request");

  await admin.page.getByRole("row", { name: new RegExp(DEMO.emailA) }).getByRole("button", { name: "Restore" }).click();
  await admin.page.getByText(`Invited ${DEMO.emailA}`).waitFor();
  const [inv] = await sql()<{ revoked_at: Date | null }[]>`SELECT revoked_at FROM portal_invites WHERE email = ${DEMO.emailA}`;
  assert.equal(inv.revoked_at, null);
  // The old session stays dead (revoke ended it); a new link works.
  await customer.page.goto(`${BASE}/orders`);
  assert.match(customer.page.url(), /\/login$/);
  const again = await signIn(DEMO.emailA, /\/orders$/);
  await again.ctx.close();
  await customer.ctx.close();
  await admin.ctx.close();
});

test("giving access to an address that is not a Contact warns, and still cannot sign in", async () => {
  const email = "new-buyer@example.org";
  const { ctx, page } = await signIn(ADMIN, /\/admin$/);
  await page.goto(`${BASE}/admin/access`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Give access" }).click();
  await page.waitForURL(/done=/);
  assert.ok(await page.getByText("no SmartSuite Contact with this email").first().isVisible());
  const [inv] = await sql()<{ invited_by: string }[]>`SELECT invited_by FROM portal_invites WHERE email = ${email}`;
  assert.equal(inv.invited_by, ADMIN);
  // Invite alone is not enough.
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto(`${BASE}/auth/verify?token=${await mintToken(email)}`);
  await p2.getByRole("button", { name: "Sign in" }).click();
  await p2.waitForURL(/\/login\?error=link$/);
  await sql()`DELETE FROM portal_invites WHERE email = ${email}`;
  await ctx.close();
});

test("the audit log records admin views and changes", async () => {
  const { ctx, page } = await signIn(ADMIN, /\/admin$/);
  await page.goto(`${BASE}/admin/audit?email=${encodeURIComponent(ADMIN)}`);
  const t = await page.locator("main").innerText();
  for (const label of ["Admin signed in", "Admin viewed account", "Admin viewed order", "Admin revoked access", "Admin gave access"]) {
    assert.ok(t.includes(label), `missing ${label}`);
  }
  assert.ok(t.includes("Sample Private Clinic"), "account views show the account name");
  await ctx.close();
});

test("review mode: the sample admin button signs in to the admin area", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.getByRole("button", { name: "Sign in as NCOS admin (sample)" }).click();
  await page.waitForURL(/\/admin$/);
  assert.ok(await page.getByText("admin@example.com").isVisible());
  // ...and stops being an admin the moment real data exists.
  await sql()`INSERT INTO accounts (id, name) VALUES ('realacct00000000000002', 'VA Fargo')`;
  try {
    const res = await fetch(`${BASE}/admin`, { headers: { cookie: await cookieHeader(ctx) }, redirect: "manual" });
    assert.equal(res.status, 404);
  } finally {
    await sql()`DELETE FROM accounts WHERE id = 'realacct00000000000002'`;
    await ctx.close();
  }
});

test("connection test button: with no key it says so, calls nothing, and is logged", async () => {
  const { ctx, page } = await signIn(ADMIN, /\/admin$/);
  await page.getByRole("button", { name: "Test SmartSuite connection" }).click();
  await page.getByText("SMARTSUITE_API_KEY is not set").waitFor();
  const [{ n }] = await sql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM access_log WHERE email = ${ADMIN} AND event = 'admin_test_connection'`;
  assert.ok(n >= 1);
  await ctx.close();
});

test("review mode: 'Run sync now' is switched off and says why", async () => {
  const { ctx, page } = await signIn(ADMIN, /\/admin$/);
  await page.getByText("Off in review mode").waitFor();
  assert.equal(await page.getByRole("button", { name: "Run sync now" }).count(), 0);
  await ctx.close();
});

test("temporary staff code: admin gets in; customers and wrong codes do not", async () => {
  // Server is started with STAFF_SIGNIN_CODE=e2e-staff-code-123456 for this test.
  await sql()`DELETE FROM access_log WHERE event = 'staff_code_failed'`;
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const attempt = async (email: string, code: string) => {
    await page.goto(`${BASE}/login`);
    await page.getByRole("link", { name: "Staff sign-in with code" }).click();
    await page.waitForURL(/\/login\/staff/);
    await page.getByRole("heading", { name: "Staff sign-in" }).waitFor();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Staff code").fill(code);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForLoadState("networkidle");
  };
  await attempt(DEMO.emailA, "e2e-staff-code-123456");
  assert.ok(await page.getByText("Wrong email or code").isVisible());
  await attempt(ADMIN, "e2e-staff-code-wrong");
  assert.ok(await page.getByText("Wrong email or code").isVisible());
  await attempt(ADMIN, "e2e-staff-code-123456");
  assert.match(page.url(), /\/admin$/);
  assert.ok(await page.getByText("Staff sign-in code is ON").isVisible());
  await sql()`DELETE FROM access_log WHERE event = 'staff_code_failed'`;
  await ctx.close();
});
