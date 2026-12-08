import type { Metadata } from "next";
import Link from "next/link";
import { Card, requireAdmin, th, theadCls } from "@/components/admin.tsx";
import { fmtDate } from "@/components/format.ts";
import { listAccounts } from "@/lib/admin.ts";
import { accountType } from "@/lib/labels.ts";

export const metadata: Metadata = { title: "Accounts" };

export default async function AccountsPage(props: PageProps<"/admin/accounts">) {
  const admin = await requireAdmin();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  const rows = await listAccounts(admin, q);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Accounts &amp; orders</h1>
          <p className="mt-1 text-sm text-ink-soft">Open an account to see its orders exactly as its customers see them.</p>
        </div>
        <form action="/admin/accounts" className="flex gap-2" role="search">
          <label htmlFor="q" className="sr-only">Search accounts</label>
          <input id="q" name="q" defaultValue={q} maxLength={60} placeholder="Name or account number"
            className="w-64 rounded-md border border-line bg-white px-3 py-2 text-sm shadow-sm" />
          <button className="rounded-md bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-strong">Search</button>
        </form>
      </div>
      <Card className="mt-6 overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className={theadCls}>
            <tr>
              <th className={th}>Account</th><th className={th}>Type</th><th className={th}>Account #</th>
              <th className={`${th} text-right`}>Orders (24 mo)</th><th className={th}>Last order</th>
              <th className={`${th} text-right`}>Customers with access</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">{q ? `No accounts match “${q}”.` : "No accounts synced yet."}</td></tr>}
            {rows.map((a) => (
              <tr key={a.id} className="hover:bg-paper">
                <td className={th}>
                  <Link href={`/admin/accounts/${a.id}`} className="font-medium text-brand underline-offset-2 hover:underline">{a.name ?? "(unnamed)"}</Link>
                  {a.company && a.company !== a.name && <span className="block text-xs text-ink-soft">{a.company}</span>}
                </td>
                <td className={th}>{accountType(a.account_type)?.label ?? "—"}</td>
                <td className={th}>{a.account_number ?? "—"}</td>
                <td className={`${th} text-right tabular-nums`}>{a.orders}</td>
                <td className={`${th} whitespace-nowrap`}>{fmtDate(a.last_order)}</td>
                <td className={`${th} text-right tabular-nums`}>{a.invited} <span className="text-ink-soft">of {a.contacts}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
