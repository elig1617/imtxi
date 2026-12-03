import type { Config, Context } from "@netlify/functions";
import { clean, db, HttpError, json, loadClaim, logEvent, readJson, requireUser, route } from "../../lib/server.mts";

export default route(async (req: Request, context: Context) => {
  const me = await requireUser();
  const claim = await loadClaim(context.params.id, me);
  const body = clean((await readJson(req)).body, 5000);
  if (!body) throw new HttpError(400, "Message is empty.");
  const [message] = await db.sql`INSERT INTO messages (claim_id, author_id, author_email, author_role, body)
    VALUES (${claim.id}, ${me.id}, ${me.email}, ${me.role}, ${body}) RETURNING *`;
  await db.sql`UPDATE claims SET updated_at = NOW() WHERE id = ${claim.id}`;
  await logEvent(claim.id, me, "message.sent");
  return json({ message }, 201);
});

export const config: Config = { path: "/api/claims/:id/messages", method: ["POST"] };
