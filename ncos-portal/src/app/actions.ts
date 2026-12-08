"use server";

import { redirect } from "next/navigation";
import { consumeMagicLink, demoSignIn, endSession, requestMagicLink, staffCodeSignIn } from "@/lib/auth.ts";

export async function requestLinkAction(formData: FormData): Promise<void> {
  await requestMagicLink(formData.get("email"));
  // Same destination whatever happened: no hint whether the address is known.
  redirect("/login/sent");
}

export async function signInAction(formData: FormData): Promise<void> {
  const kind = await consumeMagicLink(formData.get("token"));
  redirect(kind === "admin" ? "/admin" : kind === "customer" ? "/orders" : "/login?error=link");
}

export async function signOutAction(): Promise<void> {
  await endSession();
  redirect("/login?signedout=1");
}

/** Review mode only. demoSignIn() refuses unless review mode is allowed. */
export async function demoSignInAction(formData: FormData): Promise<void> {
  const kind = await demoSignIn(formData.get("buyer"));
  redirect(kind === "admin" ? "/admin" : kind === "customer" ? "/orders" : "/login");
}

/** TEMPORARY staff code sign-in (STAFF_SIGNIN_CODE). Admins only. */
export async function staffSignInAction(formData: FormData): Promise<void> {
  const r = await staffCodeSignIn(formData.get("email"), formData.get("code"));
  redirect(r === "ok" ? "/admin" : `/login/staff?error=${r}`);
}
