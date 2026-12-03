// Shared helpers for the ClaimOwed API functions.
import { getDatabase } from "@netlify/database";
import { getStore } from "@netlify/blobs";
import { getUser, verifyRequestOrigin } from "@netlify/identity";

export const db = getDatabase();

// Uploaded files. Keys are server-generated: claims/<claimId>/<docId>/<chunk>.
export const files = () => getStore({ name: "claim-files", consistency: "strong" });

export const STAFF_ROLES = ["adjuster", "admin"];
export const KINDS = [
  "policy", "declarations", "denial_letter", "insurer_estimate", "our_estimate",
  "photo", "video", "receipt", "correspondence", "other",
] as const;
export const STAGES = [
  "Intake", "Documents", "AI review", "Adjuster review", "Submitted to insurer",
  "Negotiation", "Settled", "Paid",
];
// Raw bytes per upload request. Functions accept ~4.5 MB of binary per request.
export const CHUNK_BYTES = 3_500_000;
// Downloads stream through a function, which caps a response at 20 MB.
export const MAX_FILE_BYTES = 19_000_000;
export const ALLOWED_TYPES = [
  "application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic",
  "text/plain", "text/csv", "video/mp4", "video/quicktime",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

export type Me = { id: string; email: string | null; name: string | null; role: "client" | "adjuster" | "admin"; staff: boolean };

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function requireUser(): Promise<Me> {
  const u = await getUser();
  if (!u) throw new HttpError(401, "Please log in.");
  const roles = u.roles ?? [];
  const role = roles.includes("admin") ? "admin" : roles.includes("adjuster") ? "adjuster" : "client";
  return { id: u.id, email: u.email ?? null, name: u.name ?? null, role, staff: role !== "client" };
}

// Reject cross-site writes. Browsers always send Origin on POST/PUT/PATCH/DELETE.
export function checkOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  try { verifyRequestOrigin(req); } catch { throw new HttpError(403, "Request origin not allowed."); }
}

export type Claim = Record<string, any> & { id: string; owner_id: string };

export async function loadClaim(id: string, me: Me): Promise<Claim> {
  if (!isUuid(id)) throw new HttpError(404, "Claim not found.");
  const [claim] = await db.sql<Claim>`SELECT * FROM claims WHERE id = ${id}`;
  // Same 404 for "missing" and "not yours", so ids can't be probed.
  if (!claim || (!me.staff && claim.owner_id !== me.id)) throw new HttpError(404, "Claim not found.");
  return claim;
}

export async function logEvent(claimId: string | null, me: Me | null, action: string, detail?: unknown) {
  await db.sql`INSERT INTO events (claim_id, actor_id, actor_role, action, detail)
    VALUES (${claimId}, ${me?.id ?? null}, ${me?.role ?? "system"}, ${action}, ${detail === undefined ? null : JSON.stringify(detail)})`;
}

export const isUuid = (s: unknown): s is string =>
  typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function clean(v: unknown, max = 500): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

export function money(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) / 100 : null;
}

export function dateOrNull(v: unknown): string | null {
  const s = clean(v, 10);
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

export async function readJson(req: Request): Promise<Record<string, any>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body : {};
  } catch { throw new HttpError(400, "Expected a JSON body."); }
}

const SECURITY_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: SECURITY_HEADERS });

// Wraps a handler: origin check, typed errors -> JSON, unexpected errors -> 500.
export function route(handler: (req: Request, ctx: any) => Promise<Response>) {
  return async (req: Request, ctx: any) => {
    try {
      checkOrigin(req);
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong on our side." }, 500);
    }
  };
}
