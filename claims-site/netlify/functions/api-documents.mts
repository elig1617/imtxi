// Uploads are chunked: functions accept ~4.5 MB of binary per request, so the
// browser sends files in CHUNK_BYTES pieces that we store as separate blobs.
//   POST   /api/claims/:id/documents       start an upload  -> { document }
//   PUT    /api/documents/:docId/chunks/:n raw bytes of chunk n
//   POST   /api/documents/:docId/complete  verify every chunk arrived, mark ready
//   GET    /api/documents/:docId           download / view (auth-checked)
//   DELETE /api/documents/:docId           remove the file
import type { Config, Context } from "@netlify/functions";
import {
  ALLOWED_TYPES, CHUNK_BYTES, clean, db, files, HttpError, isUuid, json, KINDS, loadClaim, logEvent,
  MAX_FILE_BYTES, readJson, requireUser, route, type Me,
} from "../../lib/server.mts";

const chunkKey = (claimId: string, docId: string, n: number) => `claims/${claimId}/${docId}/${String(n).padStart(4, "0")}`;
const INLINE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "text/plain", "video/mp4"]);

async function loadDoc(docId: string, me: Me) {
  if (!isUuid(docId)) throw new HttpError(404, "File not found.");
  const [doc] = await db.sql<any>`SELECT * FROM documents WHERE id = ${docId}`;
  if (!doc) throw new HttpError(404, "File not found.");
  const claim = await loadClaim(doc.claim_id, me); // throws 404 if not theirs
  return { doc, claim };
}

export default route(async (req: Request, context: Context) => {
  const me = await requireUser();
  const { id, docId, action, n } = context.params;

  // Start an upload
  if (id && req.method === "POST") {
    const claim = await loadClaim(id, me);
    const b = await readJson(req);
    const filename = clean(b.filename, 200)?.replace(/[\\/\u0000-\u001f]/g, "_");
    const type = clean(b.content_type, 120)?.toLowerCase() ?? "";
    const size = Number(b.size_bytes);
    const kind = KINDS.includes(b.kind) ? b.kind : "other";
    if (!filename) throw new HttpError(400, "Missing file name.");
    if (!ALLOWED_TYPES.includes(type)) throw new HttpError(415, `We can't accept ${type || "that file type"} yet. Use PDF, photos (JPG/PNG/WebP), Word, Excel, CSV or text.`);
    if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "Empty file.");
    if (size > MAX_FILE_BYTES) throw new HttpError(413, `Files must be under ${Math.floor(MAX_FILE_BYTES / 1e6)} MB. Split large PDFs or send video links by message.`);
    const [{ n: docCount }] = await db.sql<{ n: number }>`SELECT COUNT(*)::int AS n FROM documents WHERE claim_id = ${claim.id}`;
    if (docCount >= 300) throw new HttpError(429, "This claim already has 300 files.");
    const [document] = await db.sql`INSERT INTO documents (claim_id, uploaded_by, kind, filename, content_type, size_bytes, chunk_count)
      VALUES (${claim.id}, ${me.id}, ${kind}, ${filename}, ${type}, ${size}, ${Math.ceil(size / CHUNK_BYTES)}) RETURNING *`;
    return json({ document, chunkBytes: CHUNK_BYTES }, 201);
  }

  if (!docId) throw new HttpError(405, "Method not allowed.");
  const { doc, claim } = await loadDoc(docId, me);

  // Upload one chunk
  if (action === undefined && n !== undefined && req.method === "PUT") {
    const i = Number(n);
    if (doc.status !== "uploading") throw new HttpError(409, "This upload is already finished.");
    if (doc.uploaded_by !== me.id) throw new HttpError(403, "Only the uploader can add to this file.");
    if (!Number.isInteger(i) || i < 0 || i >= doc.chunk_count) throw new HttpError(400, "Bad chunk number.");
    const bytes = await req.arrayBuffer();
    const expected = i < doc.chunk_count - 1 ? CHUNK_BYTES : Number(doc.size_bytes) - CHUNK_BYTES * (doc.chunk_count - 1);
    if (bytes.byteLength !== expected) throw new HttpError(400, `Chunk ${i} should be ${expected} bytes, got ${bytes.byteLength}.`);
    await files().set(chunkKey(claim.id, doc.id, i), bytes);
    return json({ ok: true, chunk: i });
  }

  // Finish an upload
  if (action === "complete" && req.method === "POST") {
    if (doc.status === "ready") return json({ document: doc });
    if (doc.uploaded_by !== me.id) throw new HttpError(403, "Only the uploader can finish this file.");
    const { blobs } = await files().list({ prefix: `claims/${claim.id}/${doc.id}/` });
    if (blobs.length !== doc.chunk_count) throw new HttpError(409, `Upload incomplete: ${blobs.length} of ${doc.chunk_count} parts received. Try again.`);
    const [document] = await db.sql`UPDATE documents SET status = 'ready' WHERE id = ${doc.id} RETURNING *`;
    await db.sql`UPDATE claims SET updated_at = NOW(), stage = GREATEST(stage, 2) WHERE id = ${claim.id}`;
    await logEvent(claim.id, me, "document.uploaded", { id: doc.id, filename: doc.filename, kind: doc.kind, size: Number(doc.size_bytes) });
    return json({ document });
  }

  // Download / view
  if (action === undefined && n === undefined && req.method === "GET") {
    if (doc.status !== "ready") throw new HttpError(409, "This file is still uploading.");
    const store = files();
    let i = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (i >= doc.chunk_count) return controller.close();
        const part = await store.get(chunkKey(claim.id, doc.id, i++), { type: "arrayBuffer" });
        if (part === null) return controller.error(new Error("missing chunk"));
        controller.enqueue(new Uint8Array(part));
      },
    });
    const inline = INLINE_TYPES.has(doc.content_type) && new URL(req.url).searchParams.get("download") === null;
    const safeName = encodeURIComponent(doc.filename);
    return new Response(body, {
      headers: {
        "content-type": inline ? doc.content_type : "application/octet-stream",
        "content-length": String(doc.size_bytes),
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${safeName}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  }

  // Delete
  if (action === undefined && n === undefined && req.method === "DELETE") {
    if (!me.staff && doc.uploaded_by !== me.id) throw new HttpError(403, "Only the uploader or your adjuster can delete this file.");
    const store = files();
    for (let i = 0; i < doc.chunk_count; i++) await store.delete(chunkKey(claim.id, doc.id, i));
    await db.sql`DELETE FROM documents WHERE id = ${doc.id}`;
    await logEvent(claim.id, me, "document.deleted", { id: doc.id, filename: doc.filename });
    return json({ ok: true });
  }

  throw new HttpError(405, "Method not allowed.");
});

export const config: Config = {
  path: ["/api/claims/:id/documents", "/api/documents/:docId", "/api/documents/:docId/chunks/:n", "/api/documents/:docId/:action"],
};
