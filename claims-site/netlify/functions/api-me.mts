import type { Config } from "@netlify/functions";
import { json, requireUser, route, STAGES, KINDS, CHUNK_BYTES, MAX_FILE_BYTES, ALLOWED_TYPES } from "../../lib/server.mts";

export default route(async () => {
  const me = await requireUser();
  return json({ me, stages: STAGES, kinds: KINDS, chunkBytes: CHUNK_BYTES, maxFileBytes: MAX_FILE_BYTES, allowedTypes: ALLOWED_TYPES });
});

export const config: Config = { path: "/api/me", method: ["GET"] };
