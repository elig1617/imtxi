/**
 * Go-live gate (plan §8): a contact on account A can reach nothing of account B,
 * by the UI, by editing ids in URLs, or by replaying/forging tokens and cookies.
 *
 * Runs against a built app (`npm run e2e` starts it). Uses the demo seed.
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
type Browser = import("playwright").Browser;
let browser: Browser;

const A_PO = ["999-D10001", "999-D10002", "999-D10003", "999-D10004"];
const B_PO = ["CLINIC-5001", "CLINIC-5002"];

async function mintToken(email: string, minutes = 15): Promise<string> {
  const t = newSecret();
  await sql()`INSERT INTO login_tokens (token_hash, email, expires_at)
    VALUES (${hashSecret(t)}, ${email}, now() + ${`${minutes} minutes`}::interval)`;
  return t;
}

async function signedIn(email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/auth/verify?token=${await mintToken(email)}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/orders$/);
  return { ctx, page };
}

async function orderIdOf(po: string): Promise<string> {
  const [r] = await sql()<{ id: string }[]>`SELECT id FROM orders WHERE po_number = ${po}`;
  return r.id;
}

before(async () => {
  await sql()`UPDATE portal_invites SET revoked_at = NULL`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await sql().end();
});

test("anonymous visitors are sent to login, from every portal URL", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  for (const path of ["/", "/orders", `/orders/${await orderIdOf(A_PO[0])}`]) {
    await page.goto(BASE + path);
    assert.match(page.url(), /\/login$/, path);
  }
  await ctx.close();
});

test("the login form answers the same for known and unknown emails", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  for (const email of [DEMO.emailA, "nobody@example.com", DEMO.emailNotInvited]) {
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Work email").fill(email);
    await page.getByRole("button", { name: /Email me/ }).click();
    await page.waitForURL(/\/login\/sent$/);
    assert.ok(await page.getByText("If that address has portal access").isVisible());
  }
  await ctx.close();
});

test("account A sees all of A's orders and none of B's", async () => {
  const { ctx, page } = await signedIn(DEMO.emailA);
  const body = await page.locator("body").innerText();
  for (const po of A_PO) assert.ok(body.includes(po), `missing ${po}`);
  for (const po of B_PO) assert.ok(!body.includes(po), `LEAK: ${po} visible to A`);
  assert.ok(body.includes("Sample VA Medical Center"));
  assert.ok(!body.includes("Sample Private Clinic"), "LEAK: B's account name");
  await ctx.close();
});

test("editing the URL to B's order id gives a 404, identical to a made-up id", async () => {
  const { ctx, page } = await signedIn(DEMO.emailA);
  const bId = await orderIdOf(B_PO[0]);
  const r1 = await page.goto(`${BASE}/orders/${bId}`);
  assert.equal(r1!.status(), 404);
  const leaked = await page.locator("body").innerText();
  assert.ok(leaked.includes("Order not found"));
  for (const s of [...B_PO, "777700000000", "Sample Private Clinic", "189.20"]) assert.ok(!leaked.includes(s), `LEAK: ${s}`);

  const r2 = await page.goto(`${BASE}/orders/ffffffffffffffffffffffff`);
  assert.equal(r2!.status(), 404);
  // Raw HTML too (RSC payload included), not just visible text.
  const html = await (await ctx.request.get(`${BASE}/orders/${bId}`)).text();
  for (const s of [...B_PO, "777700000000", "Sample Private Clinic"]) assert.ok(!html.includes(s), `LEAK in HTML: ${s}`);
  const [log] = await sql()`SELECT event, order_id FROM access_log WHERE event = 'denied' ORDER BY id DESC LIMIT 1`;
  assert.equal(log.event, "denied");
  await ctx.close();
});

test("search and filters cannot reach B", async () => {
  const { ctx, page } = await signedIn(DEMO.emailA);
  for (const q of ["CLINIC", "5001", "%", "_", "' OR 1=1 --"]) {
    await page.goto(`${BASE}/orders?q=${encodeURIComponent(q)}`);
    const t = await page.locator("body").innerText();
    for (const po of B_PO) assert.ok(!t.includes(po), `LEAK via q=${q}`);
  }
  for (const f of ["open", "shipped", "unpaid", "all"]) {
    await page.goto(`${BASE}/orders?filter=${f}&page=1`);
    const t = await page.locator("body").innerText();
    for (const po of B_PO) assert.ok(!t.includes(po), `LEAK via filter=${f}`);
  }
  await ctx.close();
});

test("order detail shows lines, tracking link and payment", async () => {
  const { ctx, page } = await signedIn(DEMO.emailA);
  await page.goto(`${BASE}/orders/${await orderIdOf("999-D10001")}`);
  const t = await page.locator("body").innerText();
  assert.ok(t.includes("PO 999-D10001"));
  assert.ok(t.includes("Wrist brace, left, large"));
  assert.ok(t.includes("Paid"));
  assert.ok(t.includes("$68.22"));
  const href = await page.getByRole("link", { name: "1ZDEMO0000000000A1" }).getAttribute("href");
  assert.equal(href, "https://www.ups.com/track?tracknum=1ZDEMO0000000000A1");
  await ctx.close();
});

test("B sees only B", async () => {
  const { ctx, page } = await signedIn(DEMO.emailB);
  const t = await page.locator("body").innerText();
  for (const po of B_PO) assert.ok(t.includes(po));
  for (const po of A_PO) assert.ok(!t.includes(po), `LEAK: ${po} visible to B`);
  const r = await page.goto(`${BASE}/orders/${await orderIdOf(A_PO[0])}`);
  assert.equal(r!.status(), 404);
  await ctx.close();
});

test("a sign-in link works once, and expired links fail", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const token = await mintToken(DEMO.emailA);
  await page.goto(`${BASE}/auth/verify?token=${token}`);
  // Opening the link alone (as a mail scanner would) must not use it up.
  await page.goto(`${BASE}/auth/verify?token=${token}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/orders$/);

  const ctx2 = await browser.newContext();
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/auth/verify?token=${token}`);
  await p2.getByRole("button", { name: "Sign in" }).click();
  await p2.waitForURL(/\/login\?error=link$/);

  await p2.goto(`${BASE}/auth/verify?token=${await mintToken(DEMO.emailA, -1)}`);
  await p2.getByRole("button", { name: "Sign in" }).click();
  await p2.waitForURL(/\/login\?error=link$/);

  await p2.goto(`${BASE}/auth/verify?token=garbage`);
  await p2.getByRole("button", { name: "Sign in" }).click();
  await p2.waitForURL(/\/login\?error=link$/);
  await ctx.close();
  await ctx2.close();
});

test("a Contact who is not invited (e.g. a veteran) cannot get in, even with a valid token", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/auth/verify?token=${await mintToken(DEMO.emailNotInvited)}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/login\?error=link$/);
  await page.goto(`${BASE}/orders`);
  assert.match(page.url(), /\/login$/);
  await ctx.close();
});

test("forged or tampered session cookies are refused", async () => {
  // Real session id with one character changed, and random well-formed ids.
  const { ctx: real } = await signedIn(DEMO.emailA);
  const valid = (await real.cookies()).find((c) => c.name.endsWith("ncos_session"))!;
  const flipped = valid.value.slice(0, -1) + (valid.value.endsWith("A") ? "B" : "A");
  for (const value of [flipped, newSecret(), "x", ""]) {
    for (const name of ["__Host-ncos_session", "ncos_session"]) {
      const res = await fetch(`${BASE}/orders`, { headers: { cookie: `${name}=${value}` }, redirect: "manual" });
      assert.equal(res.status, 307, `${name}=${value.slice(0, 6)}…`);
      assert.match(res.headers.get("location") ?? "", /\/login$/);
    }
  }
  // The genuine cookie still works (the check above is not vacuous).
  const ok = await fetch(`${BASE}/orders`, { headers: { cookie: `${valid.name}=${valid.value}` }, redirect: "manual" });
  assert.equal(ok.status, 200);
  await real.close();
});

test("revoking an invite ends access on the next request", async () => {
  const { ctx, page } = await signedIn(DEMO.emailB);
  await sql()`UPDATE portal_invites SET revoked_at = now() WHERE email = ${DEMO.emailB}`;
  await page.goto(`${BASE}/orders`);
  assert.match(page.url(), /\/login$/);
  await sql()`UPDATE portal_invites SET revoked_at = NULL WHERE email = ${DEMO.emailB}`;
  await ctx.close();
});

test("re-pointing a Contact to another account in SmartSuite moves access with it", async () => {
  const { ctx, page } = await signedIn(DEMO.emailB);
  await sql()`UPDATE contacts SET account_ids = ${[DEMO.accountA]} WHERE email = ${DEMO.emailB}`;
  await page.goto(`${BASE}/orders`);
  const t = await page.locator("body").innerText();
  assert.ok(t.includes(A_PO[0]) && !t.includes(B_PO[0]));
  await sql()`UPDATE contacts SET account_ids = ${[DEMO.accountB]} WHERE email = ${DEMO.emailB}`;
  await ctx.close();
});

test("sign out ends the session server-side (old cookie is dead)", async () => {
  const { ctx, page } = await signedIn(DEMO.emailA);
  const cookies = await ctx.cookies();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login\?signedout=1$/);
  const ctx2 = await browser.newContext();
  await ctx2.addCookies(cookies);
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/orders`);
  assert.match(p2.url(), /\/login$/);
  await ctx.close();
  await ctx2.close();
});

test("order pages are never cacheable and never leak a referrer", async () => {
  const { ctx } = await signedIn(DEMO.emailA);
  const r = await ctx.request.get(`${BASE}/orders`);
  assert.match(r.headers()["cache-control"], /no-store/);
  assert.equal(r.headers()["referrer-policy"], "same-origin");
  assert.match(r.headers()["content-security-policy"], /frame-ancestors 'none'/);
  await ctx.close();
});

test("review mode: sample sign-in buttons work and are scoped like any login", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  assert.ok(await page.getByText("Review copy: sample data only").isVisible());
  await page.getByRole("button", { name: "Sign in as Sample Private Clinic" }).click();
  await page.waitForURL(/\/orders$/);
  const t = await page.locator("body").innerText();
  for (const po of B_PO) assert.ok(t.includes(po));
  for (const po of A_PO) assert.ok(!t.includes(po), `LEAK: ${po}`);
  await ctx.close();
});

test("review mode: sample sign-in disappears and is refused once a real account exists", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  const button = page.getByRole("button", { name: "Sign in as Sample VA Medical Center" });
  await button.waitFor();
  // A real account arrives (first sync) while the page is open.
  await sql()`INSERT INTO accounts (id, name) VALUES ('realacct00000000000001', 'VA Fargo')`;
  try {
    await button.click(); // stale button: the server must still refuse
    await page.waitForURL(/\/login$/);
    await page.goto(`${BASE}/orders`);
    assert.match(page.url(), /\/login$/);
    await page.goto(`${BASE}/login`);
    assert.equal(await page.getByRole("button", { name: /Sign in as Sample/ }).count(), 0);
  } finally {
    await sql()`DELETE FROM accounts WHERE id = 'realacct00000000000001'`;
    await ctx.close();
  }
});
