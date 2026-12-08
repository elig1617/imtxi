import "server-only";
import type { AdminViewer, Viewer } from "./auth.ts";
import { TABLES } from "./allowlist.ts";
import { HISTORY_MONTHS } from "./data.ts";
import { sql } from "./db.ts";
import { normalizeEmail } from "./tokens.ts";
import { testConnection, type ConnectionTestResult } from "../sync/check.ts";
import { startBackgroundSync, type StartSyncResult } from "../sync/trigger.ts";

/**
 * Admin-only reads and writes. Every function takes an AdminViewer, which
 * only getAdmin() can produce. Nothing here reads or stores API keys: the
 * sync-health page reports only whether a setting is present.
 */

export const AUDIT_PAGE_SIZE = 100;
const ACCOUNT_ID = /^[A-Za-z0-9]{6,64}$/;

export interface AccountRow {
  id: string;
  name: string | null;
  company: string | null;
  account_type: string | null;
  account_number: string | null;
  orders: number;
  last_order: string | null;
  contacts: number;
  invited: number;
}

export async function listAccounts(_admin: AdminViewer, q = ""): Promise<AccountRow[]> {
  const db = sql();
  const term = q.trim().slice(0, 60);
  const like = "%" + term.replace(/[\\%_]/g, "\\$&") + "%";
  return db<AccountRow[]>`
    SELECT a.id, a.name, a.company, a.account_type, a.account_number,
      (SELECT count(*) FROM orders o WHERE o.account_id = a.id AND o.deleted_at IS NULL
         AND (o.order_date IS NULL OR o.order_date >= (current_date - ${`${HISTORY_MONTHS} months`}::interval)))::int AS orders,
      (SELECT max(o.order_date)::text FROM orders o WHERE o.account_id = a.id AND o.deleted_at IS NULL) AS last_order,
      (SELECT count(*) FROM contacts c WHERE a.id = ANY(c.account_ids) AND c.deleted_at IS NULL)::int AS contacts,
      (SELECT count(*) FROM contacts c JOIN portal_invites i ON i.email = c.email AND i.revoked_at IS NULL
         WHERE a.id = ANY(c.account_ids) AND c.deleted_at IS NULL)::int AS invited
    FROM accounts a
    WHERE a.deleted_at IS NULL
      ${term ? db`AND (a.name ILIKE ${like} OR a.company ILIKE ${like} OR a.account_number ILIKE ${like})` : db``}
    ORDER BY a.name NULLS LAST
    LIMIT 500`;
}

export interface AccountContact {
  email: string;
  invite: "active" | "revoked" | "none";
  shared: number; // other accounts this contact is linked to
}

export async function getAccount(
  _admin: AdminViewer,
  accountId: string,
): Promise<{ account: Omit<AccountRow, "orders" | "last_order" | "contacts" | "invited"> & { station_id: string | null }; contacts: AccountContact[] } | null> {
  if (!ACCOUNT_ID.test(accountId)) return null;
  const db = sql();
  const [account] = await db<(Omit<AccountRow, "orders" | "last_order" | "contacts" | "invited"> & { station_id: string | null })[]>`
    SELECT id, name, company, account_type, account_number, station_id
    FROM accounts WHERE id = ${accountId} AND deleted_at IS NULL`;
  if (!account) return null;
  const contacts = await db<AccountContact[]>`
    SELECT c.email::text AS email,
      CASE WHEN i.email IS NULL THEN 'none' WHEN i.revoked_at IS NULL THEN 'active' ELSE 'revoked' END AS invite,
      (cardinality(c.account_ids) - 1)::int AS shared
    FROM contacts c LEFT JOIN portal_invites i ON i.email = c.email
    WHERE ${accountId} = ANY(c.account_ids) AND c.deleted_at IS NULL AND c.email IS NOT NULL
    ORDER BY c.email`;
  return { account, contacts };
}

/**
 * "See what this customer sees": a Viewer scoped to exactly one account,
 * for the shared order pages. Only an admin can get one.
 */
export async function viewerForAccount(admin: AdminViewer, accountId: string): Promise<Viewer | null> {
  if (!ACCOUNT_ID.test(accountId)) return null;
  const [a] = await sql()<{ id: string; name: string | null }[]>`
    SELECT id, name FROM accounts WHERE id = ${accountId} AND deleted_at IS NULL`;
  if (!a) return null;
  return { email: admin.email, accountIds: [a.id], accounts: [a] } as unknown as Viewer;
}

export interface InviteRow {
  email: string;
  invited_at: Date;
  invited_by: string;
  note: string | null;
  revoked_at: Date | null;
  is_contact: boolean;
  accounts: string[] | null;
  last_login: Date | null;
}

export async function listInvites(_admin: AdminViewer): Promise<InviteRow[]> {
  return sql()<InviteRow[]>`
    SELECT i.email::text AS email, i.invited_at, i.invited_by, i.note, i.revoked_at,
      (c.email IS NOT NULL) AS is_contact,
      (SELECT array_agg(COALESCE(a.name, a.id) ORDER BY a.name) FROM accounts a
         WHERE a.id = ANY(c.account_ids) AND a.deleted_at IS NULL) AS accounts,
      (SELECT max(l.at) FROM access_log l WHERE l.email = i.email AND l.event = 'login') AS last_login
    FROM portal_invites i
    LEFT JOIN contacts c ON c.email = i.email AND c.deleted_at IS NULL
    ORDER BY i.revoked_at IS NOT NULL, i.email`;
}

export type InviteResult = { ok: true; email: string; warning?: string } | { ok: false; error: string };

export async function addInvite(admin: AdminViewer, rawEmail: unknown, rawNote: unknown): Promise<InviteResult> {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "That is not a valid email address." };
  const note = typeof rawNote === "string" ? rawNote.trim().slice(0, 200) || null : null;
  const db = sql();
  await db`
    INSERT INTO portal_invites (email, invited_by, note) VALUES (${email}, ${admin.email}, ${note})
    ON CONFLICT (email) DO UPDATE SET revoked_at = NULL, invited_by = EXCLUDED.invited_by,
      invited_at = now(), note = COALESCE(EXCLUDED.note, portal_invites.note)`;
  const [c] = await db<{ n: number }[]>`
    SELECT cardinality(account_ids)::int AS n FROM contacts WHERE email = ${email} AND deleted_at IS NULL`;
  const warning = !c
    ? "Invited, but there is no SmartSuite Contact with this email yet. They can sign in once one is synced."
    : c.n === 0
      ? "Invited, but this Contact is not linked to any Account, so they will see nothing until it is."
      : undefined;
  return { ok: true, email, warning };
}

/** Revokes the invite AND ends any session the person has open right now. */
export async function revokeInvite(_admin: AdminViewer, rawEmail: unknown): Promise<InviteResult> {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "That is not a valid email address." };
  const db = sql();
  const rows = await db`UPDATE portal_invites SET revoked_at = now() WHERE email = ${email} AND revoked_at IS NULL RETURNING email`;
  await db`UPDATE sessions SET revoked_at = now() WHERE email = ${email} AND revoked_at IS NULL`;
  if (rows.length === 0) return { ok: false, error: "No active invite for that address." };
  return { ok: true, email };
}

export interface SyncRun {
  id: number;
  mode: string;
  started_at: Date;
  finished_at: Date | null;
  ok: boolean | null;
  api_calls: number | null;
  rows_upserted: number | null;
  rows_deleted: number | null;
  error: string | null;
}

export async function syncHealth(_admin: AdminViewer) {
  const db = sql();
  const budget = Number(process.env.SYNC_MONTHLY_CALL_BUDGET ?? 12_000);
  const [runs, [{ used }], tables, watermarks, [{ invites, sessions }]] = await Promise.all([
    db<SyncRun[]>`
      SELECT id::int, mode, started_at, finished_at, ok, api_calls, rows_upserted, rows_deleted, error
      FROM sync_runs ORDER BY started_at DESC LIMIT 25`,
    db<{ used: number }[]>`
      SELECT COALESCE(SUM(api_calls), 0)::int AS used FROM sync_runs WHERE started_at >= date_trunc('month', now())`,
    Promise.all(
      TABLES.map(async (t) => {
        const [r] = await db.unsafe<{ live: number; deleted: number }[]>(
          `SELECT count(*) FILTER (WHERE deleted_at IS NULL)::int AS live,
                  count(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS deleted FROM ${t.name}`,
        );
        return { name: t.name, ...r };
      }),
    ),
    db<{ table_name: string; watermark: Date }[]>`SELECT table_name, watermark FROM sync_state`,
    db<{ invites: number; sessions: number }[]>`
      SELECT (SELECT count(*) FROM portal_invites WHERE revoked_at IS NULL)::int AS invites,
             (SELECT count(*) FROM sessions WHERE revoked_at IS NULL AND expires_at > now())::int AS sessions`,
  ]);
  const lastOk = runs.find((r) => r.ok && r.finished_at) ?? null;
  const lastFailed = runs.find((r) => r.finished_at && !r.ok) ?? null;
  return {
    now: Date.now(),
    runs,
    used,
    budget,
    tables,
    watermarks: new Map(watermarks.map((w) => [w.table_name, w.watermark])),
    lastOk,
    lastFailed,
    invites,
    sessions,
    // Presence only. Values are never read into a page.
    config: {
      smartsuiteKey: Boolean(process.env.SMARTSUITE_API_KEY),
      workspace: Boolean(process.env.SMARTSUITE_WORKSPACE_ID),
      postmark: Boolean(process.env.POSTMARK_SERVER_TOKEN && process.env.EMAIL_FROM),
      syncSecret: Boolean(process.env.SYNC_TRIGGER_SECRET),
      appUrl: Boolean(process.env.APP_URL),
      reviewMode: process.env.PORTAL_DEMO === "1",
      staffCode: Boolean(process.env.STAFF_SIGNIN_CODE),
    },
  };
}

export interface AuditRow {
  id: number;
  at: Date;
  email: string | null;
  event: string;
  order_id: string | null;
  po_number: string | null;
  detail: string | null;
  account_name: string | null;
  ip: string | null;
}

export async function auditLog(
  _admin: AdminViewer,
  opts: { email?: string; event?: string; page?: number } = {},
): Promise<{ rows: AuditRow[]; page: number; more: boolean; events: string[] }> {
  const db = sql();
  const page = Math.max(1, Math.min(500, Math.floor(opts.page ?? 1)));
  const email = (opts.email ?? "").trim().slice(0, 254);
  const event = (opts.event ?? "").trim().slice(0, 40);
  const rows = await db<AuditRow[]>`
    SELECT l.id::int, l.at, l.email::text AS email, l.event, l.order_id, o.po_number, l.detail, a.name AS account_name, l.ip
    FROM access_log l
    LEFT JOIN orders o ON o.id = l.order_id
    LEFT JOIN accounts a ON a.id = l.detail AND l.event LIKE 'admin_view_%' 
    WHERE TRUE
      ${email ? db`AND l.email ILIKE ${"%" + email.replace(/[\\%_]/g, "\\$&") + "%"}` : db``}
      ${event ? db`AND l.event = ${event}` : db``}
    ORDER BY l.at DESC, l.id DESC
    LIMIT ${AUDIT_PAGE_SIZE + 1} OFFSET ${(page - 1) * AUDIT_PAGE_SIZE}`;
  const events = (await db<{ event: string }[]>`SELECT DISTINCT event FROM access_log ORDER BY event`).map((r) => r.event);
  return { rows: rows.slice(0, AUDIT_PAGE_SIZE), page, more: rows.length > AUDIT_PAGE_SIZE, events };
}

/** SmartSuite connection test (counts and field names only). Admins only. */
export async function runConnectionTest(_admin: AdminViewer): Promise<ConnectionTestResult> {
  return testConnection();
}

export type { StartSyncResult } from "../sync/trigger.ts";

/** "Run sync now". Admins only; the trigger logic is in src/sync/trigger.ts. */
export async function startSync(_admin: AdminViewer, rawAccountId: unknown): Promise<StartSyncResult> {
  return startBackgroundSync(rawAccountId);
}
