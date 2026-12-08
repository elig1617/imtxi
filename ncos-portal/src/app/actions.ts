"use server";

import { redirect } from "next/navigation";
import { consumeMagicLink, endSession, requestMagicLink } from "@/lib/auth.ts";

export async function requestLinkAction(formData: FormData): Promise<void> {
  await requestMagicLink(formData.get("email"));
  // Same destination whatever happened: no hint whether the address is known.
  redirect("/login/sent");
}

export async function signInAction(formData: FormData): Promise<void> {
  const ok = await consumeMagicLink(formData.get("token"));
  redirect(ok ? "/orders" : "/login?error=link");
}

export async function signOutAction(): Promise<void> {
  await endSession();
  redirect("/login?signedout=1");
}
