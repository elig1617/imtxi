import "server-only";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { cache } from "react";
import { sql } from "./db.ts";
import { DEMO_ADMIN, isAdminEmail } from "./admins.ts";
import { DEMO_BUYERS, demoAllowed, type DemoBuyer } from "./demo.ts";
import { sendMagicLink } from "./email.ts";
import { checkStaffCode } from "./staffcode.ts";
import { hashSecret, looksLikeSecret, newSecret, normalizeEmail } from "./tokens.ts";

const TOKEN_TTL_MIN = 15;
const SESSION_TTL_HOURS = 8;
const MAX_LINKS_PER_EMAIL_15MIN = 3;
const MAX_LINKS_PER_IP_15MIN = 10;

const isProd = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = isProd ? "__Host-ncos_session" : "ncos_session";

declare const viewerBrand: unique symbol;

/**
 * Who is looking. Built only by getViewer() from a server-side session row.
 * Data functions take a Viewer, never a bare account id.
 */
export type Viewer = {
  readonly email: string;
  readonly accountIds: readonly string[];
  readonly accounts: readonly { id: string; name: string | null }[];
  readonly [viewerBrand]: true;
};

declare const adminBrand: unique symbol;

/**
 * An NCOS staff admin. Built only by getAdmin(). Admin-only functions in
 * src/lib/admin.ts take one, so they cannot be called from a customer page
 * by mistake: there is no other way to get the value.
 */
export type AdminViewer = {
  readonly email: string;
  readonly [adminBrand]: true;
};

/** Where a fresh session should land. */
export type SessionKind = "admin" | "customer";

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return (
    h.get("x-nf-client-connection-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    h.get("x-real-ip") ??
    null
  );
}

function appUrl(): string {
  // Never build the link from the Host header: that would let anyone make
  // us email a link to their own domain.
  const u = process.env.APP_URL ?? process.env.URL;
  if (!u) {
    if (isProd) throw new Error("APP_URL must be set in production");
    return "http://localhost:3000";
  }
  return u.replace(/\/$/, "");
}

/** Accounts an invited, live contact may see. Empty array = no access. */
async function accessFor(email: string): Promise<{ id: string; name: string | null }[]> {
  const db = sql();
  const contacts = await db<{ account_ids: string[] }[]>`
    SELECT c.account_ids FROM contacts c
    JOIN portal_invites i ON i.email = c.email AND i.revoked_at IS NULL
    WHERE c.email = ${email} AND c.deleted_at IS NULL`;
  // SmartSuite enforces one contact per email. If the mirror ever has two, refuse.
  if (contacts.length !== 1) return [];
  const ids = contacts[0].account_ids ?? [];
  if (ids.length === 0) return [];
  return db<{ id: string; name: string | null }[]>`
    SELECT id, name FROM accounts WHERE id = ANY(${ids}::text[]) AND deleted_at IS NULL ORDER BY name`;
}

export async function logEvent(
  event: string,
  email: string | null,
  orderId?: string | null,
  detail?: string | null,
): Promise<void> {
  try {
    await sql()`INSERT INTO access_log (email, event, order_id, ip, detail)
      VALUES (${email}, ${event}, ${orderId ?? null}, ${await clientIp()}, ${detail?.slice(0, 300) ?? null})`;
  } catch (e) {
    console.error("access_log write failed", e instanceof Error ? e.message : e);
  }
}

/**
 * Step 1: someone typed an email. Always resolves the same way whether or
 * not the address is known, so the form cannot be used to probe who is a customer.
 */
export async function requestMagicLink(rawEmail: unknown): Promise<void> {
  const email = normalizeEmail(rawEmail);
  if (!email) return;
  const db = sql();
  const ip = await clientIp();

  const [{ byEmail, byIp }] = await db<{ byEmail: number; byIp: number }[]>`
    SELECT
      (SELECT count(*) FROM login_tokens WHERE email = ${email} AND created_at > now() - interval '15 minutes')::int AS "byEmail",
      (SELECT count(*) FROM login_tokens WHERE request_ip = ${ip} AND created_at > now() - interval '15 minutes')::int AS "byIp"`;
  if (byEmail >= MAX_LINKS_PER_EMAIL_15MIN || (ip && byIp >= MAX_LINKS_PER_IP_15MIN)) return;

  // Record the attempt either way: it is what the IP rate limit counts.
  const token = newSecret();
  const allowed = (await isAdminEmail(email)) || (await accessFor(email)).length > 0;
  await db`
    INSERT INTO login_tokens (token_hash, email, expires_at, request_ip, used_at)
    VALUES (${hashSecret(token)}, ${email}, now() + ${`${TOKEN_TTL_MIN} minutes`}::interval, ${ip},
            CASE WHEN ${!allowed} THEN now() END)`;
  if (!allowed) return;

  // Send after the response, so a known address does not answer slower
  // than an unknown one.
  const link = `${appUrl()}/auth/verify?token=${token}`;
  after(async () => {
    try {
      await sendMagicLink(email, link);
    } catch (e) {
      console.error("magic link send failed", e instanceof Error ? e.message : e);
    }
  });
}

/**
 * Step 2: the link was opened and the person pressed "Sign in". Consumes the
 * token atomically, re-checks access, opens a session.
 * Returns null if the link is used, expired, unknown, or access was withdrawn.
 */
export async function consumeMagicLink(token: unknown): Promise<SessionKind | null> {
  if (!looksLikeSecret(token)) return null;
  const db = sql();
  const [row] = await db<{ email: string }[]>`
    UPDATE login_tokens SET used_at = now()
    WHERE token_hash = ${hashSecret(token)} AND used_at IS NULL AND expires_at > now()
    RETURNING email`;
  if (!row) return null;
  return openSession(row.email);
}

/**
 * Opens a session for an email after re-checking access. Shared by the
 * magic link and (review mode only) the sample sign-in.
 */
async function openSession(email: string): Promise<SessionKind | null> {
  const db = sql();
  const admin = await isAdminEmail(email);
  if (!admin && (await accessFor(email)).length === 0) {
    await logEvent("denied", email);
    return null;
  }
  const sessionSecret = newSecret();
  await db`
    INSERT INTO sessions (id_hash, email, expires_at)
    VALUES (${hashSecret(sessionSecret)}, ${email}, now() + ${`${SESSION_TTL_HOURS} hours`}::interval)`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionSecret, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_HOURS * 3600,
  });
  await logEvent(admin ? "admin_login" : "login", email);
  return admin ? "admin" : "customer";
}

/** Review mode only: sign in as a sample buyer or the sample admin. Refused unless demoAllowed(). */
export async function demoSignIn(which: unknown): Promise<SessionKind | null> {
  if (typeof which !== "string" || !(which === "admin" || Object.hasOwn(DEMO_BUYERS, which))) return null;
  if (!(await demoAllowed())) return null;
  return openSession(which === "admin" ? DEMO_ADMIN.email : DEMO_BUYERS[which as DemoBuyer].email);
}

/**
 * TEMPORARY: admin sign-in with STAFF_SIGNIN_CODE, before email works.
 * See src/lib/staffcode.ts. Returns "locked" or "wrong" without saying which part failed.
 */
export async function staffCodeSignIn(rawEmail: unknown, rawCode: unknown): Promise<"ok" | "locked" | "wrong"> {
  const r = await checkStaffCode(rawEmail, rawCode, await clientIp());
  if (!r.ok) return r.reason === "locked" ? "locked" : "wrong";
  if ((await openSession(r.email)) !== "admin") return "wrong";
  await logEvent("staff_code_login", r.email);
  return "ok";
}

/** The live session's email, or null. Shared by getViewer() and getAdmin(). */
const currentSessionEmail = cache(async (): Promise<string | null> => {
  const jar = await cookies();
  const secret = jar.get(SESSION_COOKIE)?.value;
  if (!looksLikeSecret(secret)) return null;
  const db = sql();
  const [s] = await db<{ email: string; stale: boolean }[]>`
    SELECT email, last_seen_at < now() - interval '5 minutes' AS stale FROM sessions
    WHERE id_hash = ${hashSecret(secret)} AND revoked_at IS NULL AND expires_at > now()`;
  if (!s) return null;
  if (s.stale) {
    await db`UPDATE sessions SET last_seen_at = now() WHERE id_hash = ${hashSecret(secret)}`;
  }
  return s.email;
});

/**
 * The current admin, or null. Re-checks PORTAL_ADMIN_EMAILS on every
 * request, so removing an address there ends that admin's access at once.
 */
export const getAdmin = cache(async (): Promise<AdminViewer | null> => {
  const email = await currentSessionEmail();
  if (!email || !(await isAdminEmail(email))) return null;
  return { email } as unknown as AdminViewer;
});

/**
 * The current viewer, or null. Re-checks the invite and the contact's
 * account links on every request, so revoking access or re-pointing a
 * Contact in SmartSuite takes effect at the next sync without a logout.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const email = await currentSessionEmail();
  if (!email) return null;
  const accounts = await accessFor(email);
  if (accounts.length === 0) return null;
  return {
    email,
    accountIds: accounts.map((a) => a.id),
    accounts,
  } as unknown as Viewer;
});

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const secret = jar.get(SESSION_COOKIE)?.value;
  if (looksLikeSecret(secret)) {
    const [s] = await sql()<{ email: string }[]>`
      UPDATE sessions SET revoked_at = now() WHERE id_hash = ${hashSecret(secret)} RETURNING email`;
    if (s) await logEvent("logout", s.email);
  }
  jar.delete(SESSION_COOKIE);
}
