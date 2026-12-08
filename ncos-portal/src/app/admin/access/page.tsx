import type { Metadata } from "next";
import { inviteAction, revokeAction } from "@/app/admin/actions.ts";
import { Card, requireAdmin, th, theadCls } from "@/components/admin.tsx";
import { fmtStamp } from "@/components/format.ts";
import { Notice } from "@/components/Notice.tsx";
import { listInvites } from "@/lib/admin.ts";

export const metadata: Metadata = { title: "Customer access" };

export default async function AccessPage(props: PageProps<"/admin/access">) {
  const admin = await requireAdmin();
  const sp = await props.searchParams;
  const invites = await listInvites(admin);
  const active = invites.filter((i) => !i.revoked_at).length;

  return (
    <>
      <h1 className="text-2xl font-semibold">Customer access</h1>
      <p className="mt-1 text-sm text-ink-soft">
        To sign in, a person needs both a SmartSuite Contact with their email (linked to an Account) and access given here.
        {" "}{active} {active === 1 ? "person has" : "people have"} access.
      </p>

      <div className="mt-6"><Notice sp={sp} /></div>

      <Card title="Give someone access">
        <form action={inviteAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="returnTo" value="/admin/access" />
          <label className="text-sm">
            <span className="mb-1 block font-medium">Email</span>
            <input name="email" type="email" required maxLength={254} placeholder="buyer@va.gov"
              className="block w-full rounded-md border border-line bg-white px-3 py-2 shadow-sm" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Note <span className="font-normal text-ink-soft">(optional)</span></span>
            <input name="note" maxLength={200} placeholder="e.g. Fargo purchasing"
              className="block w-full rounded-md border border-line bg-white px-3 py-2 shadow-sm" />
          </label>
          <button className="rounded-md bg-brand px-4 py-2 font-medium text-white hover:bg-brand-strong">Give access</button>
        </form>
        <p className="mt-3 text-xs text-ink-soft">
          This does not email them. Tell them to go to the portal and enter their email to get a sign-in link.
        </p>
      </Card>

      <Card className="mt-6 overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className={theadCls}>
            <tr>
              <th className={th}>Email</th><th className={th}>Accounts they see</th><th className={th}>Status</th>
              <th className={th}>Last sign-in</th><th className={th}>Given by</th><th className={th}><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {invites.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">No one has been given access yet.</td></tr>}
            {invites.map((i) => (
              <tr key={i.email} className={i.revoked_at ? "text-ink-soft" : ""}>
                <td className={th}>
                  <span className="font-medium">{i.email}</span>
                  {i.note && <span className="block text-xs text-ink-soft">{i.note}</span>}
                </td>
                <td className={th}>
                  {!i.is_contact ? (
                    <span className="text-amber-700">No SmartSuite Contact with this email</span>
                  ) : i.accounts?.length ? (
                    i.accounts.join(", ")
                  ) : (
                    <span className="text-amber-700">Contact not linked to an account</span>
                  )}
                </td>
                <td className={th}>
                  {i.revoked_at ? `Revoked ${fmtStamp(i.revoked_at)}` : i.is_contact && i.accounts?.length ? <span className="text-emerald-700">Can sign in</span> : <span className="text-amber-700">Cannot sign in yet</span>}
                </td>
                <td className={`${th} whitespace-nowrap`}>{i.last_login ? fmtStamp(i.last_login) : "never"}</td>
                <td className={`${th} text-xs`}>{i.invited_by}<span className="block text-ink-soft">{fmtStamp(i.invited_at)}</span></td>
                <td className={`${th} text-right`}>
                  <form action={i.revoked_at ? inviteAction : revokeAction}>
                    <input type="hidden" name="email" value={i.email} />
                    <input type="hidden" name="returnTo" value="/admin/access" />
                    {i.revoked_at ? (
                      <button className="rounded-md border border-brand px-2.5 py-1 text-xs font-medium text-brand hover:bg-accent">Restore</button>
                    ) : (
                      <button aria-label={`Revoke ${i.email}`} className="rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">Revoke</button>
                    )}
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="mt-4 text-xs text-ink-soft">
        Revoking signs the person out immediately. Admins are set in Netlify (PORTAL_ADMIN_EMAILS), not here.
      </p>
    </>
  );
}
