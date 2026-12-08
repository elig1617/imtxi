"use server";

import { notFound, redirect } from "next/navigation";
import { addInvite, revokeInvite, runConnectionTest, startSync, type StartSyncResult } from "@/lib/admin.ts";
import type { ConnectionTestResult } from "@/sync/check.ts";
import { getAdmin, logEvent } from "@/lib/auth.ts";

/**
 * Admin server actions. Each re-checks getAdmin() itself: a server action is
 * a public POST endpoint, whatever page its form was rendered on.
 */

function back(returnTo: unknown, params: Record<string, string>): never {
  // Only our own admin pages, never an arbitrary URL.
  const path = typeof returnTo === "string" && /^\/admin(\/[A-Za-z0-9/_-]*)?$/.test(returnTo) ? returnTo : "/admin/access";
  redirect(`${path}?${new URLSearchParams(params)}`);
}

export async function inviteAction(formData: FormData): Promise<void> {
  const admin = await getAdmin();
  if (!admin) notFound();
  const r = await addInvite(admin, formData.get("email"), formData.get("note"));
  if (!r.ok) back(formData.get("returnTo"), { error: r.error });
  await logEvent("admin_invite", admin.email, null, r.email);
  back(formData.get("returnTo"), r.warning ? { done: `Invited ${r.email}`, warning: r.warning } : { done: `Invited ${r.email}` });
}

export async function revokeAction(formData: FormData): Promise<void> {
  const admin = await getAdmin();
  if (!admin) notFound();
  const r = await revokeInvite(admin, formData.get("email"));
  if (!r.ok) back(formData.get("returnTo"), { error: r.error });
  await logEvent("admin_revoke", admin.email, null, r.email);
  back(formData.get("returnTo"), { done: `Revoked ${r.email} and signed them out` });
}

/** For useActionState: (previous result, form) → new result. */
export async function testConnectionAction(
  _prev: ConnectionTestResult | null,
  _form: FormData,
): Promise<ConnectionTestResult> {
  const admin = await getAdmin();
  if (!admin) notFound();
  const r = await runConnectionTest(admin);
  await logEvent("admin_test_connection", admin.email, null, r.reason ?? (r.ok ? "ok" : "failed"));
  return r;
}

export async function startSyncAction(_prev: StartSyncResult | null, form: FormData): Promise<StartSyncResult> {
  const admin = await getAdmin();
  if (!admin) notFound();
  const accountId = form.get("scope") === "account" ? form.get("accountId") : "";
  const r = await startSync(admin, accountId);
  await logEvent("admin_start_sync", admin.email, null, `${accountId ? `account ${String(accountId).slice(0, 64)}` : "full"}: ${r.ok ? "started" : r.message}`);
  return r;
}
