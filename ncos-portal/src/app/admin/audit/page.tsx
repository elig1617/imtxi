import type { Metadata } from "next";
import Link from "next/link";
import { Card, requireAdmin, th, theadCls } from "@/components/admin.tsx";
import { fmtStamp } from "@/components/format.ts";
import { auditLog } from "@/lib/admin.ts";

export const metadata: Metadata = { title: "Audit log" };

const EVENT_LABEL: Record<string, string> = {
  login: "Signed in",
  logout: "Signed out",
  view_list: "Viewed order list",
  view_order: "Viewed order",
  denied: "Refused",
  admin_login: "Admin signed in",
  admin_denied: "Refused: admin area",
  admin_view_account: "Admin viewed account",
  admin_view_order: "Admin viewed order",
  admin_invite: "Admin gave access",
  admin_revoke: "Admin revoked access",
  admin_test_connection: "Admin tested SmartSuite connection",
  admin_start_sync: "Admin started a sync",
  staff_code_login: "Signed in with staff code",
  staff_code_failed: "Refused: staff code",
};

export default async function AuditPage(props: PageProps<"/admin/audit">) {
  const admin = await requireAdmin();
  const sp = await props.searchParams;
  const email = typeof sp.email === "string" ? sp.email.slice(0, 254) : "";
  const event = typeof sp.event === "string" ? sp.event.slice(0, 40) : "";
  const page = Number(typeof sp.page === "string" ? sp.page : 1) || 1;
  const log = await auditLog(admin, { email, event, page });
  const href = (p: number) => {
    const u = new URLSearchParams();
    if (email) u.set("email", email);
    if (event) u.set("event", event);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `/admin/audit?${s}` : "/admin/audit";
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <p className="mt-1 text-sm text-ink-soft">Sign-ins, what was viewed, refused lookups and admin changes. Newest first.</p>

      <form action="/admin/audit" className="mt-6 flex flex-wrap items-end gap-3" role="search">
        <label className="text-sm">
          <span className="mb-1 block font-medium">Email contains</span>
          <input name="email" defaultValue={email} maxLength={254} className="w-64 rounded-md border border-line bg-white px-3 py-2 shadow-sm" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Event</span>
          <select name="event" defaultValue={event} className="rounded-md border border-line bg-white px-3 py-2 shadow-sm">
            <option value="">All events</option>
            {log.events.map((e) => <option key={e} value={e}>{EVENT_LABEL[e] ?? e}</option>)}
          </select>
        </label>
        <button className="rounded-md bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-strong">Filter</button>
        {(email || event) && <Link href="/admin/audit" className="py-2 text-sm text-brand">Clear</Link>}
      </form>

      <Card className="mt-4 overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className={theadCls}>
            <tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>What</th><th className={th}>About</th><th className={th}>IP</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {log.rows.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-ink-soft">Nothing recorded.</td></tr>}
            {log.rows.map((r) => (
              <tr key={r.id}>
                <td className={`${th} whitespace-nowrap`}>{fmtStamp(r.at)}</td>
                <td className={th}>{r.email ?? "—"}</td>
                <td className={th}>
                  <span className={r.event.includes("denied") ? "font-medium text-rose-700" : r.event.startsWith("admin_") ? "text-amber-800" : ""}>
                    {EVENT_LABEL[r.event] ?? r.event}
                  </span>
                </td>
                <td className={`${th} text-xs`}>
                  {r.po_number ? `PO ${r.po_number}` : r.order_id ? <span className="font-mono">{r.order_id}</span> : null}
                  {(r.account_name ?? r.detail) && <span className="block text-ink-soft">{r.account_name ?? r.detail}</span>}
                </td>
                <td className={`${th} font-mono text-xs text-ink-soft`}>{r.ip ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
        {log.page > 1 ? <Link href={href(log.page - 1)} className="font-medium text-brand">← Newer</Link> : <span />}
        <span className="text-ink-soft">Page {log.page}</span>
        {log.more ? <Link href={href(log.page + 1)} className="font-medium text-brand">Older →</Link> : <span />}
      </nav>
    </>
  );
}
