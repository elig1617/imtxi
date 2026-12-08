/**
 * TEMPORARY staff sign-in with a code, for demoing real data before email
 * (Postmark) is set up. Remove STAFF_SIGNIN_CODE in Netlify before any
 * customer is invited; with it unset this whole path is off.
 *
 * - Only addresses in PORTAL_ADMIN_EMAILS (never the review-mode sample admin).
 * - The code is compared as SHA-256 digests with timingSafeEqual.
 * - Lockout from access_log: 5 failures per IP / 15 min, 20 site-wide / 1 h.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { parseAdminEmails } from "./admins.ts";
import { sql } from "./db.ts";
import { normalizeEmail } from "./tokens.ts";

export const MIN_CODE_LENGTH = 16;
const MAX_FAILS_PER_IP_15MIN = 5;
const MAX_FAILS_SITEWIDE_1H = 20;

export function staffCodeEnabled(): boolean {
  return (process.env.STAFF_SIGNIN_CODE ?? "").length >= MIN_CODE_LENGTH;
}

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

export type StaffCodeResult = { ok: true; email: string } | { ok: false; reason: "off" | "locked" | "wrong" };

export async function checkStaffCode(rawEmail: unknown, rawCode: unknown, ip: string | null): Promise<StaffCodeResult> {
  if (!staffCodeEnabled()) return { ok: false, reason: "off" };
  const db = sql();
  const [{ byIp, total }] = await db<{ byIp: number; total: number }[]>`
    SELECT
      count(*) FILTER (WHERE ip = ${ip} AND at > now() - interval '15 minutes')::int AS "byIp",
      count(*) FILTER (WHERE at > now() - interval '1 hour')::int AS total
    FROM access_log WHERE event = 'staff_code_failed' AND at > now() - interval '1 hour'`;
  if ((ip && byIp >= MAX_FAILS_PER_IP_15MIN) || total >= MAX_FAILS_SITEWIDE_1H) return { ok: false, reason: "locked" };

  const email = normalizeEmail(rawEmail);
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  const isAdmin = email !== null && parseAdminEmails(process.env.PORTAL_ADMIN_EMAILS).has(email);
  // Always compare, so a non-admin email takes the same time as a wrong code.
  const codeOk = timingSafeEqual(digest(code), digest(process.env.STAFF_SIGNIN_CODE ?? ""));
  if (isAdmin && codeOk && email) return { ok: true, email };

  await db`INSERT INTO access_log (email, event, ip) VALUES (${email}, 'staff_code_failed', ${ip})`;
  return { ok: false, reason: "wrong" };
}
