/**
 * Incremental sync, every 20 minutes, 06:00–19:40 US Eastern, Mon–Fri.
 * (Cron is UTC: 11–23 covers 6am–7pm EST / 7am–8pm EDT.)
 * Scheduled functions have a 30 s limit; an incremental pull fits comfortably.
 */
import type { Config } from "@netlify/functions";
import { runSync } from "../../src/sync/run.ts";

const incrementalSync = async () => {
  if (process.env.PORTAL_DEMO === "1") {
    console.log("Review mode (PORTAL_DEMO=1): sync disabled");
    return new Response(null, { status: 204 });
  }
  const r = await runSync({ mode: "incremental", log: console.log });
  console.log(JSON.stringify(r));
};

export default incrementalSync;

export const config: Config = {
  schedule: "*/20 11-23 * * 1-5",
};
