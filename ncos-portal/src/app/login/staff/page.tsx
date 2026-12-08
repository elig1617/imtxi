import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { staffSignInAction } from "@/app/actions.ts";
import { AuthCard } from "@/components/AuthCard.tsx";
import { getAdmin } from "@/lib/auth.ts";
import { staffCodeEnabled } from "@/lib/staffcode.ts";

export const metadata: Metadata = { title: "Staff sign-in" };

/** TEMPORARY: exists only while STAFF_SIGNIN_CODE is set in Netlify. */
export default async function StaffLoginPage(props: PageProps<"/login/staff">) {
  await connection(); // read STAFF_SIGNIN_CODE at request time, not at build
  if (!staffCodeEnabled()) notFound();
  if (await getAdmin()) redirect("/admin");
  const sp = await props.searchParams;
  return (
    <AuthCard title="Staff sign-in">
      {sp.error === "wrong" && (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">Wrong email or code.</p>
      )}
      {sp.error === "locked" && (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
          Too many attempts. Try again in 15 minutes.
        </p>
      )}
      <p>For Northcoast staff only, until email sign-in is set up.</p>
      <form action={staffSignInAction} className="space-y-3">
        <label className="block text-sm font-medium text-ink">
          Email
          <input name="email" type="email" required autoComplete="username" maxLength={254}
            className="mt-1 block w-full rounded-md border border-line bg-white px-3 py-2 font-normal shadow-sm" />
        </label>
        <label className="block text-sm font-medium text-ink">
          Staff code
          <input name="code" type="password" required autoComplete="current-password" maxLength={200}
            className="mt-1 block w-full rounded-md border border-line bg-white px-3 py-2 font-normal shadow-sm" />
        </label>
        <button type="submit" className="w-full rounded-md bg-ink px-4 py-2.5 font-medium text-white hover:bg-ink/90">Sign in</button>
      </form>
      <p className="text-center text-xs"><Link href="/login" className="text-brand">← Back</Link></p>
    </AuthCard>
  );
}
