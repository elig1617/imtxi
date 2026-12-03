//   POST  /api/claims/:id/reviews  queue an AI review  -> { review }; the browser then calls /api/review-run
//   GET   /api/reviews/:rid        poll status
//   PATCH /api/reviews/:rid        adjuster approves / adds a note
import type { Config, Context } from "@netlify/functions";
import { clean, db, HttpError, isUuid, json, loadClaim, logEvent, readJson, requireUser, route } from "../../lib/server.mts";

const DAILY_LIMIT = 10;

export default route(async (req: Request, context: Context) => {
  const me = await requireUser();
  const { id, rid } = context.params;

  if (id && req.method === "POST") {
    const claim = await loadClaim(id, me);
    const b = await readJson(req);
    const ids = Array.isArray(b.document_ids) ? b.document_ids.filter(isUuid).slice(0, 300) : [];
    const [{ n }] = await db.sql<{ n: number }>`SELECT COUNT(*)::int AS n FROM reviews
      WHERE claim_id = ${claim.id} AND created_at > NOW() - INTERVAL '1 day'`;
    if (!me.staff && n >= DAILY_LIMIT) throw new HttpError(429, `Up to ${DAILY_LIMIT} AI reviews per claim per day. Your adjuster can run more.`);
    const [busy] = await db.sql`SELECT id FROM reviews WHERE claim_id = ${claim.id} AND status IN ('queued','running')
      AND created_at > NOW() - INTERVAL '20 minutes' LIMIT 1`;
    if (busy) throw new HttpError(409, "A review is already running for this claim.");
    const [review] = await db.sql`INSERT INTO reviews (claim_id, requested_by, document_ids)
      VALUES (${claim.id}, ${me.id}, ${ids}::uuid[]) RETURNING id, status, created_at`;
    await logEvent(claim.id, me, "review.requested", { review: review.id, files: ids.length || "all" });
    return json({ review }, 201);
  }

  if (!isUuid(rid)) throw new HttpError(404, "Review not found.");
  const [review] = await db.sql<any>`SELECT * FROM reviews WHERE id = ${rid}`;
  if (!review) throw new HttpError(404, "Review not found.");
  await loadClaim(review.claim_id, me);

  if (req.method === "GET") {
    // A background run that died (timeout, crash) never reports back.
    if (["queued", "running"].includes(review.status) && Date.now() - new Date(review.created_at).getTime() > 20 * 60_000) {
      await db.sql`UPDATE reviews SET status = 'failed', error = 'Timed out. Please run it again with fewer files.' WHERE id = ${rid}`;
      review.status = "failed";
    }
    return json({ review });
  }

  if (req.method === "PATCH") {
    if (!me.staff) throw new HttpError(403, "Only a licensed adjuster can approve a review.");
    if (review.status !== "done") throw new HttpError(409, "Only a finished review can be approved.");
    const b = await readJson(req);
    const note = clean(b.adjuster_note, 5000);
    const approve = b.approved === true;
    const [updated] = await db.sql`UPDATE reviews SET adjuster_note = ${note},
        approved_by = ${approve ? me.email ?? me.id : null}, approved_at = ${approve ? new Date().toISOString() : null}
      WHERE id = ${rid} RETURNING *`;
    if (approve) await db.sql`UPDATE claims SET updated_at = NOW(), stage = GREATEST(stage, 4) WHERE id = ${review.claim_id}`;
    await logEvent(review.claim_id, me, approve ? "review.approved" : "review.noted", { review: rid });
    return json({ review: updated });
  }

  throw new HttpError(405, "Method not allowed.");
});

export const config: Config = {
  path: ["/api/claims/:id/reviews", "/api/reviews/:rid"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 60 },
};
