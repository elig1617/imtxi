/**
 * Nightly: hands off to the background function, which has 15 minutes
 * instead of 30 seconds (a full pull is ~70 SmartSuite pages).
 */
import type { Config } from "@netlify/functions";

const startNightlyReconcile = async () => {
  const base = process.env.URL;
  const secret = process.env.SYNC_TRIGGER_SECRET;
  if (!base || !secret) {
    console.error("URL or SYNC_TRIGGER_SECRET missing; nightly reconcile not started");
    return;
  }
  const res = await fetch(`${base}/.netlify/functions/sync-full-background`, {
    method: "POST",
    headers: { "x-sync-secret": secret },
  });
  console.log(`Started full reconcile: HTTP ${res.status}`);
};

export default startNightlyReconcile;

export const config: Config = {
  schedule: "17 7 * * *", // 02:17 EST / 03:17 EDT
};
