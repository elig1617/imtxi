// AI claim review: reads the claim's documents and returns a structured analysis
// that a licensed adjuster checks before anything goes to the insurer.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import { db, files, STAGES } from "./server.mts";

export const MODEL = () => Netlify.env.get("CLAIMS_AI_MODEL") || "claude-opus-5-5";

const amount = z.number().nullable().describe("US dollars, or null if not stated in the documents");

export const ReviewSchema = z.object({
  plain_english_summary: z.string().describe("4-8 sentences for the homeowner: where the claim stands, the main problem, and what happens next. No jargon."),
  claim_snapshot: z.object({
    insurer: z.string().nullable(),
    policy_number: z.string().nullable(),
    claim_number: z.string().nullable(),
    policy_form: z.string().nullable().describe("e.g. HO-3, HO-5, DP-3, condo HO-6, commercial"),
    policy_period: z.string().nullable(),
    loss_type: z.string().nullable(),
    loss_date: z.string().nullable(),
    deductible: z.string().nullable().describe("As written, e.g. '$2,500' or '2% of Coverage A (wind/hail)'"),
    settlement_basis: z.string().nullable().describe("Replacement cost, actual cash value, or mixed — as the policy states"),
  }),
  coverage_limits: z.array(z.object({ coverage: z.string(), limit: z.string(), source: z.string() })),
  documents_reviewed: z.array(z.object({
    filename: z.string(),
    document_type: z.string(),
    key_points: z.array(z.string()),
  })),
  coverage_analysis: z.array(z.object({
    issue: z.string(),
    policy_language: z.string().describe("Short exact quote, or empty string if the policy wasn't provided"),
    source: z.string().describe("filename and page"),
    assessment: z.string(),
    strength: z.enum(["strong", "moderate", "weak", "unclear"]),
  })),
  insurer_positions: z.array(z.object({
    insurer_reason: z.string().describe("What the insurer said, e.g. 'wear and tear exclusion'"),
    source: z.string(),
    response: z.string().describe("How a policyholder advocate would answer it, grounded in the documents"),
    evidence_needed: z.array(z.string()),
  })),
  line_item_gaps: z.array(z.object({
    item: z.string(),
    insurer_amount: amount,
    suggested_amount: amount,
    rationale: z.string(),
    source: z.string(),
  })),
  estimated_gap: z.object({
    insurer_total: amount,
    supported_total: amount.describe("What the evidence supports so far. Null if there isn't enough to estimate."),
    gap: amount,
    confidence: z.enum(["high", "medium", "low", "insufficient"]),
    explanation: z.string(),
  }),
  contents_items: z.array(z.object({
    description: z.string(),
    room: z.string().nullable(),
    quantity: z.number().nullable(),
    age_years: z.number().nullable(),
    replacement_cost: amount,
    source: z.string(),
  })).describe("Personal property visible in photos or listed in documents. Empty if none."),
  missing_documents: z.array(z.object({
    document: z.string(),
    why: z.string(),
    priority: z.enum(["high", "medium", "low"]),
  })),
  deadlines: z.array(z.object({
    deadline: z.string(),
    when: z.string().describe("A date, or the rule (e.g. 'within 60 days of the proof-of-loss request')"),
    source: z.string(),
  })),
  red_flags: z.array(z.string()).describe("Problems that could hurt the claim: inconsistencies, late notice, possible exclusions, anything that looks inflated"),
  next_steps: z.array(z.object({
    step: z.string(),
    owner: z.enum(["homeowner", "adjuster"]),
    priority: z.enum(["now", "soon", "later"]),
  })),
  draft_letter: z.object({
    to: z.string(),
    subject: z.string(),
    body: z.string().describe("A firm, professional letter to the insurer. Placeholders in [brackets] for anything unknown. Marked DRAFT."),
  }),
  limitations: z.string().describe("What you could not read or verify, and what an adjuster must check by hand"),
});
export type Review = z.infer<typeof ReviewSchema>;

const SYSTEM = `You are the claim analyst at a licensed public adjusting firm. You work for the policyholder, never the insurer.
You prepare a first-pass review that a licensed public adjuster checks before anything is sent to the insurer or relied on by the homeowner.

Rules:
- Ground every statement in the documents provided. Cite the filename (and page for PDFs) in each "source" field.
- Never invent policy language, amounts, dates or damage. If something isn't in the documents, say so and add it to missing_documents.
- Never inflate. A supported, defensible number beats a bigger one. Flag anything that looks exaggerated or inconsistent in red_flags, even if it hurts the claim — the firm refuses fraudulent claims.
- Use the insurer's own estimate line by line where one is provided; compare it with photos, the homeowner's description and normal repair scope (code upgrades, matching, overhead and profit, permits, debris removal, contents, additional living expenses).
- Think about the state's rules when a state is given (deadlines, appraisal clauses, matching statutes, prompt-payment laws), but mark anything you are unsure of as needing adjuster verification.
- plain_english_summary is read by a stressed homeowner: be calm, clear and honest. No guarantees about outcomes.
- This is not legal advice; say in limitations when a lawyer should be consulted.`;

type Doc = { id: string; filename: string; content_type: string; size_bytes: string | number; chunk_count: number; kind: string };
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const TEXT_TYPES = new Set(["text/plain", "text/csv"]);
const MAX_TOTAL_BYTES = 20_000_000; // keeps the base64 request under the 32 MB API limit
const MAX_IMAGE_BYTES = 5_000_000; // per-image API limit
const MAX_IMAGES = 60;

async function readDoc(claimId: string, d: Doc): Promise<Buffer> {
  const store = files();
  const parts: Buffer[] = [];
  for (let i = 0; i < d.chunk_count; i++) {
    const part = await store.get(`claims/${claimId}/${d.id}/${String(i).padStart(4, "0")}`, { type: "arrayBuffer" });
    if (part === null) throw new Error(`Missing part ${i} of ${d.filename}`);
    parts.push(Buffer.from(part));
  }
  return Buffer.concat(parts);
}

export async function runReview(reviewId: string) {
  const [review] = await db.sql<any>`UPDATE reviews SET status = 'running', started_at = NOW()
    WHERE id = ${reviewId} AND status = 'queued' RETURNING *`;
  if (!review) return; // already picked up (background retries) or missing

  try {
    const [claim] = await db.sql<any>`SELECT * FROM claims WHERE id = ${review.claim_id}`;
    const docs = review.document_ids.length
      ? await db.sql<Doc>`SELECT * FROM documents WHERE claim_id = ${claim.id} AND status = 'ready' AND id = ANY(${review.document_ids}::uuid[]) ORDER BY created_at`
      : await db.sql<Doc>`SELECT * FROM documents WHERE claim_id = ${claim.id} AND status = 'ready' ORDER BY created_at`;

    const content: Anthropic.ContentBlockParam[] = [];
    const skipped: string[] = [];
    let total = 0;
    let images = 0;
    // Policy and insurer paperwork first, photos last.
    const order = ["policy", "declarations", "denial_letter", "insurer_estimate", "our_estimate", "correspondence", "receipt", "other", "photo"];
    docs.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));

    for (const d of docs) {
      const size = Number(d.size_bytes);
      const label = `File: ${d.filename} (marked as: ${d.kind.replace(/_/g, " ")})`;
      const isPdf = d.content_type === "application/pdf";
      const isImage = IMAGE_TYPES.has(d.content_type);
      const isText = TEXT_TYPES.has(d.content_type);
      if (!isPdf && !isImage && !isText) { skipped.push(`${d.filename} (AI can't read ${d.content_type} yet — upload as PDF or photo)`); continue; }
      if (total + size > MAX_TOTAL_BYTES) { skipped.push(`${d.filename} (over the size budget for one review — run a second review with fewer files)`); continue; }
      if (isImage && size > MAX_IMAGE_BYTES) { skipped.push(`${d.filename} (photo over 5 MB)`); continue; }
      if (isImage && images >= MAX_IMAGES) { skipped.push(`${d.filename} (over ${MAX_IMAGES} photos)`); continue; }
      const bytes = await readDoc(claim.id, d);
      total += size;
      content.push({ type: "text", text: label });
      if (isPdf) {
        content.push({ type: "document", title: d.filename, source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } });
      } else if (isImage) {
        images++;
        content.push({ type: "image", source: { type: "base64", media_type: d.content_type as "image/jpeg", data: bytes.toString("base64") } });
      } else {
        content.push({ type: "text", text: bytes.toString("utf8").slice(0, 200_000) });
      }
    }

    const facts = {
      claim_name: claim.title, insurer: claim.insurer, policy_number: claim.policy_number, claim_number: claim.claim_number,
      loss_type: claim.loss_type, loss_date: claim.loss_date, state: claim.state, property_address: claim.address,
      insurer_first_offer: claim.first_offer, homeowner_description: claim.description,
      current_stage: STAGES[claim.stage - 1],
    };
    content.push({
      type: "text",
      text: `Claim details entered by the homeowner (verify against the documents):\n${JSON.stringify(facts, null, 2)}\n\n` +
        (skipped.length ? `Files not included in this review: ${skipped.join("; ")}\n\n` : "") +
        (docs.length ? "" : "No documents have been uploaded yet. Work from the details above and focus on what to collect.\n\n") +
        "Produce the claim review.",
    });

    const client = new Anthropic(); // Netlify AI Gateway injects the key and base URL
    const stream = client.messages.stream({
      model: MODEL(),
      max_tokens: 32000,
      output_config: { effort: "high", format: zodOutputFormat(ReviewSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") throw new Error("The AI declined to review this material. An adjuster will review it by hand.");
    if (message.stop_reason === "max_tokens") throw new Error("The review ran too long. Try again with fewer files.");
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const parsed = ReviewSchema.safeParse(JSON.parse(text));
    if (!parsed.success) throw new Error("The AI returned an incomplete review. Please run it again.");
    const result = { ...parsed.data, skipped_files: skipped };

    await db.sql`UPDATE reviews SET status = 'done', result = ${JSON.stringify(result)}, model = ${message.model},
        input_tokens = ${message.usage.input_tokens}, output_tokens = ${message.usage.output_tokens}, completed_at = NOW()
      WHERE id = ${reviewId}`;
    await db.sql`UPDATE claims SET updated_at = NOW(), stage = GREATEST(stage, 3) WHERE id = ${claim.id}`;
    await db.sql`INSERT INTO events (claim_id, actor_role, action, detail)
      VALUES (${claim.id}, 'system', 'review.done', ${JSON.stringify({ review: reviewId, files: docs.length - skipped.length, skipped: skipped.length })})`;
  } catch (e) {
    let msg = e instanceof Error ? e.message : String(e);
    if (e instanceof Anthropic.APIError) {
      console.error("AI review API error", e.status, e.message);
      msg = e.status === 413 || /too long|too large|exceed/i.test(e.message)
        ? "Too much material for one review. Select fewer files and run it again."
        : e.status === 429 ? "The AI service is busy. Please try again in a minute."
        : "The AI service returned an error. Please try again.";
    } else {
      console.error("AI review failed", e);
    }
    await db.sql`UPDATE reviews SET status = 'failed', error = ${msg.slice(0, 500)}, completed_at = NOW() WHERE id = ${reviewId}`;
  }
}
