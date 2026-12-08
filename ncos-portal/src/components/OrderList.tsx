import Link from "next/link";
import { Badge } from "@/components/Badge.tsx";
import { fmtDate, fmtMoney } from "@/components/format.ts";
import { HISTORY_MONTHS, type listOrders, type OrderFilter } from "@/lib/data.ts";
import { deliveryStatus, orderStatus, paymentStatus } from "@/lib/labels.ts";

export const FILTERS: { key: OrderFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "shipped", label: "Shipped" },
  { key: "unpaid", label: "Awaiting payment" },
];

/** Reads ?q, ?filter, ?page the same way for every orders page. */
export function parseOrderParams(sp: Record<string, string | string[] | undefined>) {
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  const filter = FILTERS.some((f) => f.key === sp.filter) ? (sp.filter as OrderFilter) : "all";
  const page = Number(typeof sp.page === "string" ? sp.page : 1) || 1;
  return { q, filter, page };
}

/**
 * The orders table customers see. The admin "customer view" renders this
 * same component, so it shows exactly what the customer sees.
 *  listPath   where search/filter/page links point (e.g. /orders)
 *  orderPath  prefix for an order's link (e.g. /orders/)
 */
export function OrderList({
  result,
  q,
  filter,
  accounts,
  listPath,
  orderPath,
  title = "Orders",
}: {
  result: Awaited<ReturnType<typeof listOrders>>;
  q: string;
  filter: OrderFilter;
  accounts: readonly { id: string; name: string | null }[];
  listPath: string;
  orderPath: string;
  title?: string;
}) {
  const multiAccount = accounts.length > 1;
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const href = (q: string, filter: OrderFilter, page = 1) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (filter !== "all") p.set("filter", filter);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${listPath}?${s}` : listPath;
  };
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {result.total} order{result.total === 1 ? "" : "s"} in the last {HISTORY_MONTHS} months
          </p>
        </div>
        <form action={listPath} className="flex gap-2" role="search">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <label htmlFor="q" className="sr-only">
            Search by PO number
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            placeholder="Search PO number"
            maxLength={60}
            className="w-56 rounded-md border border-line bg-white px-3 py-2 text-sm shadow-sm"
          />
          <button className="rounded-md bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-strong">
            Search
          </button>
        </form>
      </div>

      <nav aria-label="Filter orders" className="mt-6 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={href(q, f.key)}
            aria-current={f.key === filter ? "page" : undefined}
            className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset ${
              f.key === filter ? "bg-brand text-white ring-brand" : "bg-white text-ink ring-line hover:bg-accent"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className="bg-paper text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">
            <tr>
              <th scope="col" className="px-4 py-3">PO number</th>
              {multiAccount && <th scope="col" className="px-4 py-3">Account</th>}
              <th scope="col" className="px-4 py-3">Ordered</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Delivery</th>
              <th scope="col" className="px-4 py-3">Payment</th>
              <th scope="col" className="px-4 py-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {result.rows.length === 0 && (
              <tr>
                <td colSpan={multiAccount ? 7 : 6} className="px-4 py-10 text-center text-ink-soft">
                  {q ? `No orders match “${q}”.` : "No orders to show."}
                </td>
              </tr>
            )}
            {result.rows.map((o) => (
              <tr key={o.id} className="hover:bg-paper">
                <td className="px-4 py-3 font-medium">
                  <Link href={`${orderPath}${o.id}`} className="text-brand underline-offset-2 hover:underline">
                    {o.po_number ?? "(no PO)"}
                  </Link>
                </td>
                {multiAccount && <td className="px-4 py-3">{accountName.get(o.account_id) ?? "—"}</td>}
                <td className="whitespace-nowrap px-4 py-3">{fmtDate(o.order_date)}</td>
                <td className="px-4 py-3"><Badge label={orderStatus(o.order_status)} /></td>
                <td className="px-4 py-3">
                  <Badge label={deliveryStatus(o.delivery_status)} />
                  {o.tracking_count > 0 && (
                    <span className="ml-2 text-xs text-ink-soft">
                      {o.tracking_count} tracking #
                    </span>
                  )}
                </td>
                <td className="px-4 py-3"><Badge label={paymentStatus(o.payment_statuses, o.invoiced)} /></td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{fmtMoney(o.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {result.pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          {result.page > 1 ? (
            <Link href={href(q, filter, result.page - 1)} className="font-medium text-brand">← Newer</Link>
          ) : <span />}
          <span className="text-ink-soft">Page {result.page} of {result.pages}</span>
          {result.page < result.pages ? (
            <Link href={href(q, filter, result.page + 1)} className="font-medium text-brand">Older →</Link>
          ) : <span />}
        </nav>
      )}
    </>
  );
}
