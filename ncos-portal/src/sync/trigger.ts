import { sql } from "../lib/db.ts";

const ACCOUNT_ID = /^[A-Za-z0-9]{6,64}$/;

export type StartSyncResult = { ok: boolean; message: string };

/**
 * Starts the full reconcile in the background function (15 min limit; a
 * page request has ~26 s). The sync itself still enforces the budget and
 * never overlaps another run.
 */
export async function startBackgroundSync(
  rawAccountId: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<StartSyncResult> {
  if (process.env.PORTAL_DEMO === "1") {
    return { ok: false, message: "Review mode is on (sample data), so the sync is switched off." };
  }
  const accountId = typeof rawAccountId === "string" ? rawAccountId.trim() : "";
  if (accountId && !ACCOUNT_ID.test(accountId)) {
    return { ok: false, message: "That does not look like a SmartSuite record id (letters and digits only)." };
  }
  const base = process.env.URL ?? process.env.APP_URL;
  const secret = process.env.SYNC_TRIGGER_SECRET;
  if (!base || !secret) return { ok: false, message: "SYNC_TRIGGER_SECRET or the site URL is not set in Netlify." };
  const [running] = await sql()<{ id: number }[]>`
    SELECT id::int FROM sync_runs
    WHERE finished_at IS NULL AND mode <> 'connection-test' AND started_at > now() - interval '20 minutes' LIMIT 1`;
  if (running) return { ok: false, message: "A sync is already running. Refresh this page in a few minutes." };
  const res = await fetchImpl(`${base.replace(/\/$/, "")}/.netlify/functions/sync-full-background`, {
    method: "POST",
    headers: { "x-sync-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify(accountId ? { accountId } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 202 && !res.ok) return { ok: false, message: `The sync did not start (HTTP ${res.status}).` };
  return {
    ok: true,
    message: accountId
      ? "Started: full pull from SmartSuite, keeping only that account. Refresh in a few minutes; it appears under Recent runs."
      : "Started: full sync of every table (about 80 SmartSuite calls). Refresh in a few minutes; it appears under Recent runs.",
  };
}
