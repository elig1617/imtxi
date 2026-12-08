import "server-only";
import { sql } from "./db.ts";
import type { Viewer } from "./auth.ts";

/**
 * Read queries for the portal. Every one takes a Viewer (from getViewer())
 * and filters by viewer.accountIds in SQL. None accepts an account id.
 * Rows from other accounts never leave the database.
 */

export const HISTORY_MONTHS = 24;
export const PAGE_SIZE = 50;

export type OrderFilter = "all" | "open" | "shipped" | "unpaid";

export interface OrderListRow {
  id: string;
  po_number: string | null;
  account_id: string;
  order_date: string | null;
  order_status: string | null;
  delivery_status: string | null;
  total: string | null;
  invoiced: boolean | null;
  payment_statuses: string[] | null;
  tracking_count: number;
}

export interface OrderDetail extends OrderListRow {
  stage: string | null;
  subtotal: string | null;
  shipping_charge: string | null;
  small_order_fee: string | null;
  invoice_numbers: string[] | null;
  paid_date: string | null;
  delivered_on: string | null;
  tracking_numbers: string[] | null;
  gsa_order_number: string | null;
  account_name: string | null;
}

export interface LineItem {
  id: string;
  product_name: string | null;
  product_description: string[] | null;
  quantity: string | null;
  unit_price: string | null;
  line_status: string | null;
}

export interface Shipment {
  id: string;
  tracking_number: string | null;
  carrier: string | null;
  ship_date: string | null;
  carrier_status: string | null;
  delivery_date: string | null;
}

const COMPLETE = "fe55e581-34d9-4ed5-84d1-c0664de837d3";
const CANCELED = "a47449ce-e765-4364-8271-9bbc9ef85809";

export async function listOrders(
  viewer: Viewer,
  opts: { q?: string; filter?: OrderFilter; page?: number } = {},
): Promise<{ rows: OrderListRow[]; total: number; page: number; pages: number }> {
  const db = sql();
  const page = Math.max(1, Math.min(1000, Math.floor(opts.page ?? 1)));
  const q = (opts.q ?? "").trim().slice(0, 60);
  const filter = opts.filter ?? "all";

  const where = db`
    o.account_id = ANY(${viewer.accountIds as string[]}::text[])
    AND o.deleted_at IS NULL
    AND (o.order_date IS NULL OR o.order_date >= (current_date - ${`${HISTORY_MONTHS} months`}::interval))
    ${q ? db`AND (o.po_number ILIKE ${"%" + q.replace(/[\\%_]/g, "\\$&") + "%"} OR o.gsa_order_number ILIKE ${"%" + q.replace(/[\\%_]/g, "\\$&") + "%"})` : db``}
    ${
      filter === "open"
        ? db`AND COALESCE(o.order_status, '') NOT IN (${COMPLETE}, ${CANCELED}) AND COALESCE(o.delivery_status, 'backlog') <> 'ready_for_review'`
        : filter === "shipped"
          ? db`AND o.delivery_status IN ('in_progress', 'ready_for_review')`
          : filter === "unpaid"
            ? db`AND o.invoiced IS TRUE AND NOT (COALESCE(o.payment_statuses, '{}') <@ ARRAY['complete','x15cS']::text[] AND cardinality(array_remove(COALESCE(o.payment_statuses, '{}'), 'x15cS')) > 0)`
            : db``
    }`;

  const [{ total }] = await db<{ total: number }[]>`SELECT count(*)::int AS total FROM orders o WHERE ${where}`;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rows = await db<OrderListRow[]>`
    SELECT o.id, o.po_number, o.account_id, o.order_date::text, o.order_status, o.delivery_status,
           o.total::text, o.invoiced, o.payment_statuses,
           cardinality(COALESCE(o.tracking_numbers, '{}'))::int AS tracking_count
    FROM orders o
    WHERE ${where}
    ORDER BY o.order_date DESC NULLS LAST, o.po_number DESC
    LIMIT ${PAGE_SIZE} OFFSET ${(Math.min(page, pages) - 1) * PAGE_SIZE}`;
  return { rows, total, page: Math.min(page, pages), pages };
}

/** One order, or null if it does not exist OR belongs to another account (same answer). */
export async function getOrder(
  viewer: Viewer,
  orderId: string,
): Promise<{ order: OrderDetail; lines: LineItem[]; shipments: Shipment[] } | null> {
  if (!/^[A-Za-z0-9]{6,64}$/.test(orderId)) return null;
  const db = sql();
  const [order] = await db<OrderDetail[]>`
    SELECT o.id, o.po_number, o.account_id, o.order_date::text, o.order_status, o.stage, o.delivery_status,
           o.subtotal::text, o.shipping_charge::text, o.small_order_fee::text, o.total::text,
           o.invoiced, o.invoice_numbers, o.payment_statuses, o.paid_date::text, o.delivered_on::text,
           o.tracking_numbers, o.gsa_order_number,
           cardinality(COALESCE(o.tracking_numbers, '{}'))::int AS tracking_count,
           a.name AS account_name
    FROM orders o LEFT JOIN accounts a ON a.id = o.account_id
    WHERE o.id = ${orderId}
      AND o.account_id = ANY(${viewer.accountIds as string[]}::text[])
      AND o.deleted_at IS NULL
      AND (o.order_date IS NULL OR o.order_date >= (current_date - ${`${HISTORY_MONTHS} months`}::interval))`;
  if (!order) return null;

  // Children are fetched by the already-authorised order id.
  const [lines, shipments] = await Promise.all([
    db<LineItem[]>`
      SELECT l.id, p.name AS product_name, l.product_description, l.quantity::text, l.unit_price::text, l.line_status
      FROM line_items l LEFT JOIN products p ON p.id = l.product_id AND p.deleted_at IS NULL
      WHERE l.order_id = ${order.id} AND l.deleted_at IS NULL
      ORDER BY p.name NULLS LAST, l.id`,
    db<Shipment[]>`
      SELECT s.id, s.tracking_number, s.carrier, s.ship_date::text, s.carrier_status, s.delivery_date::text
      FROM shipments s
      WHERE s.order_id = ${order.id} AND s.deleted_at IS NULL
      ORDER BY s.ship_date NULLS LAST, s.tracking_number`,
  ]);
  return { order, lines, shipments };
}

export async function lastSyncedAt(): Promise<Date | null> {
  const [r] = await sql()<{ finished_at: Date }[]>`
    SELECT finished_at FROM sync_runs WHERE ok AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`;
  return r?.finished_at ?? null;
}
