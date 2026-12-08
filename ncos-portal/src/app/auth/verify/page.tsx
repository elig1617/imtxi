import type { Metadata } from "next";
import { signInAction } from "@/app/actions.ts";
import { AuthCard } from "@/components/AuthCard.tsx";

export const metadata: Metadata = { title: "Sign in" };

/**
 * The emailed link lands here. The token is consumed only when the person
 * presses the button (a POST), not on page load: corporate mail scanners
 * such as Outlook Safe Links open every link in an email, and would
 * otherwise use up the one-time token before the person clicks it.
 */
export default async function VerifyPage(props: PageProps<"/auth/verify">) {
  const sp = await props.searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  return (
    <AuthCard title="Finish signing in">
      <p>Press the button to sign in to the customer portal.</p>
      <form action={signInAction}>
        <input type="hidden" name="token" value={token} />
        <button
          type="submit"
          className="w-full rounded-md bg-brand px-4 py-2.5 font-medium text-white hover:bg-brand-strong"
        >
          Sign in
        </button>
      </form>
    </AuthCard>
  );
}
