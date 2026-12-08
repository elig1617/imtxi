/**
 * Who is an NCOS admin.
 *
 * Admins are named in the PORTAL_ADMIN_EMAILS environment variable (comma
 * separated), set in Netlify, not in the database and not from a web page.
 * So no one, admins included, can make someone an admin through the portal,
 * and removing an address from the variable ends that admin's access on their
 * next request.
 *
 * In review mode only, the sample admin below also counts, while demoAllowed().
 */
import { demoAllowed } from "./demo.ts";
import { normalizeEmail } from "./tokens.ts";

export const DEMO_ADMIN = { email: "admin@example.com", label: "NCOS admin (sample)" } as const;

export function parseAdminEmails(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of (raw ?? "").split(/[,;\s]+/)) {
    const e = normalizeEmail(part);
    if (e) out.add(e);
  }
  return out;
}

export async function isAdminEmail(email: string): Promise<boolean> {
  const e = normalizeEmail(email);
  if (!e) return false;
  if (parseAdminEmails(process.env.PORTAL_ADMIN_EMAILS).has(e)) return true;
  return e === DEMO_ADMIN.email && (await demoAllowed());
}
