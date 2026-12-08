/** Full reconcile (upsert everything, soft-delete what SmartSuite no longer has). */
import { timingSafeEqual } from "node:crypto";
import { runSync } from "../../src/sync/run.ts";

function secretOk(given: string | null): boolean {
  const want = process.env.SYNC_TRIGGER_SECRET;
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

const fullReconcile = async (req: Request) => {
  if (process.env.PORTAL_DEMO === "1") {
    console.log("Review mode (PORTAL_DEMO=1): sync disabled");
    return new Response(null, { status: 204 });
  }
  if (req.method !== "POST" || !secretOk(req.headers.get("x-sync-secret"))) {
    return new Response("Not found", { status: 404 });
  }
  const r = await runSync({ mode: "full", log: console.log });
  console.log(JSON.stringify(r));
};

export default fullReconcile;
