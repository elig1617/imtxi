import Link from "next/link";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/actions.ts";
import { Brand } from "@/components/Brand.tsx";
import { fmtStamp } from "@/components/format.ts";
import { getAdmin, getViewer } from "@/lib/auth.ts";
import { lastSyncedAt } from "@/lib/data.ts";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // Convenience redirect only. Every data function re-checks the viewer itself.
  const viewer = await getViewer();
  if (!viewer) redirect((await getAdmin()) ? "/admin" : "/login");
  const [synced, admin] = await Promise.all([lastSyncedAt(), getAdmin()]);

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/orders" aria-label="Orders home">
            <Brand small />
          </Link>
          <div className="flex items-center gap-4 text-sm">
            {admin && <Link href="/admin" className="font-medium text-brand">Admin</Link>}
            <span className="hidden text-right sm:block">
              <span className="block font-medium">{viewer.accounts.map((a) => a.name ?? "Account").join(", ")}</span>
              <span className="block text-xs text-ink-soft">{viewer.email}</span>
            </span>
            <form action={signOutAction}>
              <button className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-paper">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-ink-soft sm:px-6">
        Order information as of {fmtStamp(synced)}. Updates every 20 minutes on business days.
      </footer>
    </div>
  );
}
