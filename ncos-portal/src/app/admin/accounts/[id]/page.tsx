import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inviteAction, revokeAction } from "@/app/admin/actions.ts";
import { Card, requireAdmin } from "@/components/admin.tsx";
import { Notice } from "@/components/Notice.tsx";
import { OrderList, parseOrderParams } from "@/components/OrderList.tsx";
import { getAccount, viewerForAccount } from "@/lib/admin.ts";
import { logEvent } from "@/lib/auth.ts";
import { listOrders } from "@/lib/data.ts";
import { accountType } from "@/lib/labels.ts";

export const metadata: Metadata = { title: "Account" };

export default async function AdminAccountPage(props: PageProps<"/admin/accounts/[id]">) {
  const admin = await requireAdmin();
  const { id } = await props.params;
  const sp = await props.searchParams;
  const [acct, viewer] = await Promise.all([getAccount(admin, id), viewerForAccount(admin, id)]);
  if (!acct || !viewer) notFound();
  const { q, filter, page } = parseOrderParams(sp);
  const result = await listOrders(viewer, { q, filter, page });
  await logEvent("admin_view_account", admin.email, null, id);
  const { account, contacts } = acct;
  const here = `/admin/accounts/${account.id}`;

  return (
    <>
      <Link href="/admin/accounts" className="text-sm font-medium text-brand">← All accounts</Link>
      <div className="mt-3">
        <h1 className="text-2xl font-semibold">{account.name ?? "(unnamed account)"}</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {[account.company, accountType(account.account_type)?.label, account.account_number && `Account ${account.account_number}`, account.station_id && `Station ${account.station_id}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>

      <div className="mt-6"><Notice sp={sp} /></div>

      <Card title="Who can sign in for this account">
        {contacts.length === 0 ? (
          <p className="text-sm text-ink-soft">No Contacts with an email are linked to this account in SmartSuite.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {contacts.map((c) => (
              <li key={c.email} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-medium">{c.email}</span>
                  {c.shared > 0 && <span className="ml-2 text-xs text-ink-soft">also on {c.shared} other account{c.shared === 1 ? "" : "s"}</span>}
                </span>
                {c.invite === "active" ? (
                  <form action={revokeAction} className="flex items-center gap-3">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">Has access</span>
                    <input type="hidden" name="email" value={c.email} />
                    <input type="hidden" name="returnTo" value={here} />
                    <button className="rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">Revoke</button>
                  </form>
                ) : (
                  <form action={inviteAction} className="flex items-center gap-3">
                    <span className="text-xs text-ink-soft">{c.invite === "revoked" ? "Revoked" : "No access"}</span>
                    <input type="hidden" name="email" value={c.email} />
                    <input type="hidden" name="returnTo" value={here} />
                    <button className="rounded-md border border-brand px-2.5 py-1 text-xs font-medium text-brand hover:bg-accent">Give access</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-ink-soft">
          Anyone given access sees every order on every account their Contact is linked to. Some Contacts are veterans (VA
          patients); only give access to purchasing staff.
        </p>
      </Card>

      <div className="mt-8 rounded-xl border-2 border-dashed border-amber-300 p-4 sm:p-6">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-amber-800">Customer view: exactly what this account&apos;s customers see</p>
        <OrderList result={result} q={q} filter={filter} accounts={viewer.accounts} listPath={here} orderPath={`${here}/orders/`} />
      </div>
    </>
  );
}
