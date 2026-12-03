// Claims: list, create, read (with documents, reviews, messages, history), update.
import type { Config, Context } from "@netlify/functions";
import {
  clean, dateOrNull, db, HttpError, json, loadClaim, logEvent, money, readJson,
  requireUser, route, STAGES,
} from "../../lib/server.mts";

const US_STATE = /^[A-Z]{2}$/;

function claimFields(b: Record<string, any>) {
  const state = clean(b.state, 2)?.toUpperCase() ?? null;
  return {
    title: clean(b.title, 140),
    insurer: clean(b.insurer, 120),
    policy_number: clean(b.policy_number, 60),
    claim_number: clean(b.claim_number, 60),
    loss_type: clean(b.loss_type, 60),
    loss_date: dateOrNull(b.loss_date),
    state: state && US_STATE.test(state) ? state : null,
    address: clean(b.address, 300),
    description: clean(b.description, 5000),
    first_offer: money(b.first_offer),
  };
}

export default route(async (req: Request, context: Context) => {
  const me = await requireUser();
  const id = context.params.id;

  if (!id && req.method === "GET") {
    const url = new URL(req.url);
    const stage = Number(url.searchParams.get("stage")) || null;
    const claims = me.staff
      ? await db.sql`SELECT c.*,
            (SELECT COUNT(*)::int FROM documents d WHERE d.claim_id = c.id AND d.status = 'ready') AS doc_count,
            (SELECT status FROM reviews r WHERE r.claim_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_review
          FROM claims c WHERE (${stage}::int IS NULL OR c.stage = ${stage}) ORDER BY c.updated_at DESC LIMIT 500`
      : await db.sql`SELECT c.*,
            (SELECT COUNT(*)::int FROM documents d WHERE d.claim_id = c.id AND d.status = 'ready') AS doc_count,
            (SELECT status FROM reviews r WHERE r.claim_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_review
          FROM claims c WHERE c.owner_id = ${me.id} ORDER BY c.updated_at DESC`;
    return json({ claims });
  }

  if (!id && req.method === "POST") {
    const f = claimFields(await readJson(req));
    if (!f.title) throw new HttpError(400, "Give the claim a short name, e.g. “Roof – hail, May 2026”.");
    const [count] = await db.sql<{ n: number }>`SELECT COUNT(*)::int AS n FROM claims WHERE owner_id = ${me.id}`;
    if (!me.staff && count.n >= 20) throw new HttpError(429, "Claim limit reached for this account.");
    const [claim] = await db.sql`INSERT INTO claims
      (owner_id, owner_email, owner_name, title, insurer, policy_number, claim_number, loss_type, loss_date, state, address, description, first_offer)
      VALUES (${me.id}, ${me.email}, ${me.name}, ${f.title}, ${f.insurer}, ${f.policy_number}, ${f.claim_number}, ${f.loss_type},
              ${f.loss_date}, ${f.state}, ${f.address}, ${f.description}, ${f.first_offer})
      RETURNING *`;
    await logEvent(claim.id, me, "claim.created", { title: f.title });
    return json({ claim }, 201);
  }

  if (!id) throw new HttpError(405, "Method not allowed.");
  const claim = await loadClaim(id, me);

  if (req.method === "GET") {
    const [documents, reviews, messages, events] = await Promise.all([
      db.sql`SELECT id, kind, filename, content_type, size_bytes, status, uploaded_by, created_at
             FROM documents WHERE claim_id = ${id} ORDER BY created_at`,
      db.sql`SELECT id, status, document_ids, result, error, model, approved_by, approved_at, adjuster_note,
                    created_at, started_at, completed_at, input_tokens, output_tokens
             FROM reviews WHERE claim_id = ${id} ORDER BY created_at DESC LIMIT 20`,
      db.sql`SELECT id, author_id, author_email, author_role, body, created_at
             FROM messages WHERE claim_id = ${id} ORDER BY created_at LIMIT 500`,
      me.staff
        ? db.sql`SELECT action, actor_role, detail, created_at FROM events WHERE claim_id = ${id} ORDER BY created_at DESC LIMIT 100`
        : Promise.resolve([]),
    ]);
    return json({ claim, documents, reviews, messages, events });
  }

  if (req.method === "PATCH") {
    const b = await readJson(req);
    const f = claimFields({ ...claim, loss_date: claim.loss_date ? new Date(claim.loss_date).toISOString().slice(0, 10) : null, ...b });
    let stage = claim.stage;
    let assigned = claim.assigned_to;
    if (b.stage !== undefined || b.assigned_to !== undefined) {
      if (!me.staff) throw new HttpError(403, "Only your adjuster can change the claim stage.");
      if (b.stage !== undefined) {
        const s = Number(b.stage);
        if (!Number.isInteger(s) || s < 1 || s > STAGES.length) throw new HttpError(400, "Unknown stage.");
        stage = s;
      }
      if (b.assigned_to !== undefined) assigned = clean(b.assigned_to, 120);
    }
    const [updated] = await db.sql`UPDATE claims SET
        title = ${f.title ?? claim.title}, insurer = ${f.insurer}, policy_number = ${f.policy_number},
        claim_number = ${f.claim_number}, loss_type = ${f.loss_type}, loss_date = ${f.loss_date}, state = ${f.state},
        address = ${f.address}, description = ${f.description}, first_offer = ${f.first_offer},
        stage = ${stage}, assigned_to = ${assigned}, updated_at = NOW()
      WHERE id = ${id} RETURNING *`;
    await logEvent(id, me, "claim.updated", { fields: Object.keys(b) });
    if (stage !== claim.stage) await logEvent(id, me, "claim.stage", { from: claim.stage, to: stage, label: STAGES[stage - 1] });
    return json({ claim: updated });
  }

  if (req.method === "DELETE") {
    if (me.role !== "admin" && claim.owner_id !== me.id) throw new HttpError(403, "Not allowed.");
    throw new HttpError(400, "To close or delete a claim, send us a message. Files are kept for the record until the claim is closed.");
  }

  throw new HttpError(405, "Method not allowed.");
});

export const config: Config = { path: ["/api/claims", "/api/claims/:id"] };
