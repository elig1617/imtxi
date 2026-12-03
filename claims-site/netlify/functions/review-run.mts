// Background function (up to 15 minutes): runs a queued AI review.
// The caller gets 202 immediately and polls GET /api/reviews/:rid.
import type { Config } from "@netlify/functions";
import { db, isUuid, loadClaim, requireUser } from "../../lib/server.mts";
import { runReview } from "../../lib/review.mts";

export default async (req: Request) => {
  try {
    const me = await requireUser();
    const { reviewId } = await req.json();
    if (!isUuid(reviewId)) return;
    const [review] = await db.sql<any>`SELECT claim_id, requested_by FROM reviews WHERE id = ${reviewId}`;
    if (!review || review.requested_by !== me.id) return;
    await loadClaim(review.claim_id, me);
    await runReview(reviewId);
  } catch (e) {
    console.error("review-run", e);
  }
};

export const config: Config = { path: "/api/review-run", method: ["POST"], background: true };
