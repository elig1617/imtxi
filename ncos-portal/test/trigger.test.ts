import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import fullReconcile from "../netlify/functions/sync-full-background.mts";
import { startBackgroundSync } from "../src/sync/trigger.ts";
import { closeDb, freshDb, sql } from "./_db.ts";

before(freshDb);
after(closeDb);
beforeEach(async () => {
  await sql()`TRUNCATE sync_runs`;
  delete process.env.PORTAL_DEMO;
  process.env.URL = "https://portal.example";
  process.env.SYNC_TRIGGER_SECRET = "s3cret-s3cret-s3cret";
});

function recorder() {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(null, { status: 202 });
  }) as typeof fetch;
  return { calls, f };
}

test("starts the background function with the secret, full or one account", async () => {
  const { calls, f } = recorder();
  assert.equal((await startBackgroundSync("", f)).ok, true);
  assert.equal((await startBackgroundSync("6a6aacd9f20790d5b6a4c190", f)).ok, true);
  assert.equal(calls[0].url, "https://portal.example/.netlify/functions/sync-full-background");
  assert.equal((calls[0].init.headers as Record<string, string>)["x-sync-secret"], "s3cret-s3cret-s3cret");
  assert.equal(calls[0].init.body, "{}");
  assert.equal(calls[1].init.body, JSON.stringify({ accountId: "6a6aacd9f20790d5b6a4c190" }));
});

test("refuses in review mode, with a bad id, without a secret, or while a sync runs", async () => {
  const { calls, f } = recorder();
  process.env.PORTAL_DEMO = "1";
  assert.match((await startBackgroundSync("", f)).message, /Review mode/);
  delete process.env.PORTAL_DEMO;
  assert.match((await startBackgroundSync("x'; DROP", f)).message, /does not look like/);
  delete process.env.SYNC_TRIGGER_SECRET;
  assert.match((await startBackgroundSync("", f)).message, /SYNC_TRIGGER_SECRET/);
  process.env.SYNC_TRIGGER_SECRET = "s3cret-s3cret-s3cret";
  await sql()`INSERT INTO sync_runs (mode) VALUES ('full')`;
  assert.match((await startBackgroundSync("", f)).message, /already running/);
  assert.equal(calls.length, 0);
});

test("background function: wrong secret is a 404 and starts nothing", async () => {
  const res = await fullReconcile(new Request("https://x/", { method: "POST", headers: { "x-sync-secret": "wrong-wrong-wrong-wr" } }));
  assert.equal(res?.status, 404);
  assert.equal((await sql()`SELECT 1 FROM sync_runs`).length, 0);
});

test("background function: a bad accountId starts nothing; a good one runs a one-account sync", async () => {
  const headers = { "x-sync-secret": "s3cret-s3cret-s3cret", "content-type": "application/json" };
  await fullReconcile(new Request("https://x/", { method: "POST", headers, body: JSON.stringify({ accountId: "../etc" }) }));
  assert.equal((await sql()`SELECT 1 FROM sync_runs`).length, 0);

  delete process.env.SMARTSUITE_API_KEY; // the run starts, then fails cleanly without a key
  await fullReconcile(new Request("https://x/", { method: "POST", headers, body: JSON.stringify({ accountId: "6a6aacd9f20790d5b6a4c190" }) }));
  const runs = await sql()<{ mode: string; ok: boolean }[]>`SELECT mode, ok FROM sync_runs`;
  assert.deepEqual(runs.map((r) => ({ ...r })), [{ mode: "full:account", ok: false }]);
});
