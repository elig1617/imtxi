import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requestLinkAction } from "@/app/actions.ts";
import { AuthCard } from "@/components/AuthCard.tsx";
import { getViewer } from "@/lib/auth.ts";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  if (await getViewer()) redirect("/orders");
  const sp = await props.searchParams;
  return (
    <AuthCard title="Sign in">
      {sp.error === "link" && (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          That sign-in link has expired or was already used. Request a new one below.
        </p>
      )}
      {sp.signedout && (
        <p role="status" className="rounded-md border border-line bg-paper px-3 py-2">
          You have been signed out.
        </p>
      )}
      <p>Enter your work email and we will send you a one-time sign-in link. No password needed.</p>
      <form action={requestLinkAction} className="space-y-3">
        <label htmlFor="email" className="block text-sm font-medium text-ink">
          Work email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          maxLength={254}
          className="block w-full rounded-md border border-line bg-white px-3 py-2 text-ink shadow-sm focus:border-brand"
          placeholder="name@organization.gov"
        />
        <button
          type="submit"
          className="w-full rounded-md bg-brand px-4 py-2.5 font-medium text-white hover:bg-brand-strong"
        >
          Email me a sign-in link
        </button>
      </form>
    </AuthCard>
  );
}
