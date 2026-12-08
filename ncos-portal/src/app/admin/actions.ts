"use server";

import { notFound, redirect } from "next/navigation";
import { addInvite, revokeInvite } from "@/lib/admin.ts";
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
