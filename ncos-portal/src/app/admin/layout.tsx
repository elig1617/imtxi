import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { signOutAction } from "@/app/actions.ts";
import { Brand } from "@/components/Brand.tsx";
import { getAdmin, getViewer, logEvent } from "@/lib/auth.ts";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · NCOS Customer Portal" } };

const NAV = [
  { href: "/admin", label: "Sync health" },
  { href: "/admin/accounts", label: "Accounts & orders" },
  { href: "/admin/access", label: "Customer access" },
  { href: "/admin/audit", label: "Audit log" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Not found for everyone else, signed in or not: the admin area does not
  // announce that it exists. Every page and action re-checks getAdmin() too.
  const admin = await getAdmin();
  if (!admin) {
    const viewer = await getViewer();
    if (viewer) await logEvent("admin_denied", viewer.email);
    notFound();
  }
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/admin" aria-label="Admin home" className="rounded bg-white px-2 py-1">
              <Brand small />
            </Link>
            <span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-semibold text-amber-950">Admin</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-white/80 sm:block">{admin.email}</span>
            <form action={signOutAction}>
              <button className="rounded-md border border-white/30 px-3 py-1.5 font-medium hover:bg-white/10">Sign out</button>
            </form>
          </div>
        </div>
        <nav aria-label="Admin" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-t-md px-3 py-2 text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white">
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
