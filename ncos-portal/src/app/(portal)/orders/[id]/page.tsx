import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Badge } from "@/components/Badge.tsx";
import { fmtDate, fmtMoney, fmtQty } from "@/components/format.ts";
import { getViewer, logEvent } from "@/lib/auth.ts";
import { getOrder } from "@/lib/data.ts";
import {
  carrierLabel,
  carrierStatus,
  deliveryStatus,
  lineStatus,
  orderStatus,
  paymentStatus,
  trackingUrl,
} from "@/lib/labels.ts";

export const metadata: Metadata = { title: "Order" };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-ink-soft">{label}</dt>
      <dd className="mt-1 text-sm">{children}</dd>
    </div>
  );
}

function TrackingLink({ number, carrier }: { number: string; carrier?: string | null }) {
  const url = trackingUrl(number, carrier);
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className="font-mono text-brand underline-offset-2 hover:underline">
      {number}
    </a>
  ) : (
    <span className="font-mono">{number}</span>
  );
}

export default async function OrderPage(props: PageProps<"/orders/[id]">) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const { id } = await props.params;
  const data = await getOrder(viewer, id);
  if (!data) {
    // Same response for "does not exist" and "not yours".
    await logEvent("denied", viewer.email, id.slice(0, 64));
    notFound();
  }
  const { order, lines, shipments } = data;
  await logEvent("view_order", viewer.email, order.id);

  // Tracking numbers on the order that have no Shipments row yet.
  const shipped = new Set(shipments.map((s) => s.tracking_number));
  const looseTracking = (order.tracking_numbers ?? []).filter((t) => !shipped.has(t));
  const pay = paymentStatus(order.payment_statuses, order.invoiced);

  return (
    <>
      <Link href="/orders" className="text-sm font-medium text-brand">← All orders</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">PO {order.po_number ?? "(no PO)"}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {order.account_name ?? ""} · Ordered {fmtDate(order.order_date)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge label={orderStatus(order.order_status)} />
          <Badge label={deliveryStatus(order.delivery_status)} />
          <Badge label={pay} />
        </div>
      </div>

      <section className="mt-6 grid gap-6 rounded-xl border border-line bg-white p-6 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Order total"><span className="text-lg font-semibold tabular-nums">{fmtMoney(order.total)}</span></Field>
        <Field label="Payment">
          <Badge label={pay} />
          {order.paid_date && <span className="ml-2 text-ink-soft">on {fmtDate(order.paid_date)}</span>}
        </Field>
        <Field label="Invoice">{order.invoice_numbers?.length ? order.invoice_numbers.join(", ") : order.invoiced ? "Invoiced" : "Not yet invoiced"}</Field>
        <Field label="Delivered">{order.delivered_on ? fmtDate(order.delivered_on) : "—"}</Field>
        {order.gsa_order_number && <Field label="GSA order number">{order.gsa_order_number}</Field>}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Items</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
          <table className="min-w-full divide-y divide-line text-sm">
            <thead className="bg-paper text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">
              <tr>
                <th scope="col" className="px-4 py-3">Item</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3 text-right">Qty</th>
                <th scope="col" className="px-4 py-3 text-right">Unit price</th>
                <th scope="col" className="px-4 py-3 text-right">Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-ink-soft">No items recorded yet.</td></tr>
              )}
              {lines.map((l) => {
                const lineTotal = l.quantity !== null && l.unit_price !== null ? Number(l.quantity) * Number(l.unit_price) : null;
                return (
                  <tr key={l.id}>
                    <td className="px-4 py-3">
                      <span className="font-medium">{l.product_name ?? "Item"}</span>
                      {l.product_description?.length ? (
                        <span className="block text-xs text-ink-soft">{l.product_description.join(", ")}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3"><Badge label={lineStatus(l.line_status)} /></td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmtQty(l.quantity)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(l.unit_price)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(lineTotal)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-line text-sm">
              <tr><td colSpan={4} className="px-4 py-2 text-right text-ink-soft">Subtotal</td><td className="px-4 py-2 text-right tabular-nums">{fmtMoney(order.subtotal)}</td></tr>
              {Number(order.shipping_charge) > 0 && (
                <tr><td colSpan={4} className="px-4 py-2 text-right text-ink-soft">Shipping</td><td className="px-4 py-2 text-right tabular-nums">{fmtMoney(order.shipping_charge)}</td></tr>
              )}
              {Number(order.small_order_fee) > 0 && (
                <tr><td colSpan={4} className="px-4 py-2 text-right text-ink-soft">Small order fee</td><td className="px-4 py-2 text-right tabular-nums">{fmtMoney(order.small_order_fee)}</td></tr>
              )}
              <tr className="font-semibold"><td colSpan={4} className="px-4 py-2 text-right">Total</td><td className="px-4 py-2 text-right tabular-nums">{fmtMoney(order.total)}</td></tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Shipments</h2>
        {shipments.length === 0 && looseTracking.length === 0 ? (
          <p className="mt-3 rounded-xl border border-line bg-white p-6 text-sm text-ink-soft shadow-sm">
            Nothing has shipped on this order yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {shipments.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-4 shadow-sm">
                <div>
                  <div className="text-sm">
                    {s.tracking_number ? <TrackingLink number={s.tracking_number} carrier={s.carrier} /> : "Tracking pending"}
                    <span className="ml-2 text-xs text-ink-soft">{carrierLabel(s.carrier)?.label ?? ""}</span>
                  </div>
                  <div className="mt-1 text-xs text-ink-soft">
                    Shipped {fmtDate(s.ship_date)}
                    {s.delivery_date && <> · Delivered {fmtDate(s.delivery_date)}</>}
                  </div>
                </div>
                <Badge label={carrierStatus(s.carrier_status)} />
              </li>
            ))}
            {looseTracking.map((t) => (
              <li key={t} className="rounded-xl border border-line bg-white p-4 text-sm shadow-sm">
                <TrackingLink number={t} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
