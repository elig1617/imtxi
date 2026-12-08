import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { demoSignInAction, requestLinkAction } from "@/app/actions.ts";
import { AuthCard } from "@/components/AuthCard.tsx";
import { DEMO_ADMIN } from "@/lib/admins.ts";
import { getAdmin, getViewer } from "@/lib/auth.ts";
import { DEMO_BUYERS, demoAllowed } from "@/lib/demo.ts";
import { staffCodeEnabled } from "@/lib/staffcode.ts";
import Link from "next/link";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  if (await getAdmin()) redirect("/admin");
  if (await getViewer()) redirect("/orders");
  const sp = await props.searchParams;
  const demo = await demoAllowed();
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
      {staffCodeEnabled() && (
        <p className="text-center text-xs">
          <Link href="/login/staff" className="text-ink-soft underline underline-offset-2 hover:text-brand">
            Staff sign-in with code
          </Link>
        </p>
      )}
      {demo && (
        <div className="border-t border-line pt-4">
          <p className="font-medium text-ink">Review copy: sign in with sample data</p>
          <p className="mt-1">No email needed. These buttons exist only while the portal holds sample data.</p>
          <div className="mt-3 grid gap-2">
            {Object.entries(DEMO_BUYERS).map(([key, b]) => (
              <form key={key} action={demoSignInAction}>
                <input type="hidden" name="buyer" value={key} />
                <button
                  type="submit"
                  className="w-full rounded-md border border-brand px-4 py-2 font-medium text-brand hover:bg-accent"
                >
                  Sign in as {b.label}
                </button>
              </form>
            ))}
            <form action={demoSignInAction}>
              <input type="hidden" name="buyer" value="admin" />
              <button
                type="submit"
                className="w-full rounded-md border border-ink bg-ink px-4 py-2 font-medium text-white hover:bg-ink/90"
              >
                Sign in as {DEMO_ADMIN.label}
              </button>
            </form>
          </div>
        </div>
      )}
    </AuthCard>
  );
}
