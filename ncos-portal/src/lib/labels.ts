/**
 * Display labels for SmartSuite status/select value codes, copied from the
 * live schema (8 Dec 2026). Unknown codes fall back to the raw code, so a new
 * option in SmartSuite shows up rather than vanishing.
 */

export type Tone = "neutral" | "info" | "progress" | "good" | "warn" | "bad";

interface Label {
  label: string;
  tone: Tone;
}

const ORDER_STATUS: Record<string, Label> = {
  backlog: { label: "Received", tone: "neutral" }, // internal "Draft"
  "5zDOq": { label: "Under review", tone: "warn" }, // internal "Error"
  in_progress: { label: "Processing", tone: "info" },
  ready_for_review: { label: "Processing", tone: "info" }, // awaiting vendor confirmation
  "8hY9B": { label: "Confirmed, awaiting shipment", tone: "progress" },
  shippedpendinginv: { label: "Shipped", tone: "progress" },
  invoicedpendingpay: { label: "Invoiced", tone: "progress" },
  complete: { label: "Backordered", tone: "warn" },
  "fe55e581-34d9-4ed5-84d1-c0664de837d3": { label: "Complete", tone: "good" },
  "a47449ce-e765-4364-8271-9bbc9ef85809": { label: "Canceled", tone: "bad" },
  "31QF1": { label: "Under review", tone: "warn" }, // internal "Exception"
};

const DELIVERY_STATUS: Record<string, Label> = {
  backlog: { label: "Not shipped", tone: "neutral" },
  in_progress: { label: "Partially shipped", tone: "progress" },
  ready_for_review: { label: "Shipped", tone: "good" },
  wUltj: { label: "Delivery issue", tone: "bad" },
};

const PAYMENT_STATUS: Record<string, Label> = {
  backlog: { label: "Open", tone: "warn" },
  NAEkp: { label: "Invoice sent", tone: "info" },
  complete: { label: "Paid", tone: "good" },
  x15cS: { label: "Void", tone: "neutral" },
};

const LINE_STATUS: Record<string, Label> = {
  backlog: { label: "Pending", tone: "neutral" },
  in_progress: { label: "Confirmed", tone: "info" },
  ready_for_review: { label: "Shipped", tone: "good" },
  cy8wZ: { label: "Backordered", tone: "warn" },
  complete: { label: "Discontinued", tone: "bad" },
  mDstl: { label: "Returned", tone: "neutral" },
  QeqOz: { label: "Canceled", tone: "bad" },
};

const CARRIER: Record<string, Label> = {
  ups: { label: "UPS", tone: "neutral" },
  fedex: { label: "FedEx", tone: "neutral" },
  usps: { label: "USPS", tone: "neutral" },
  other: { label: "Other", tone: "neutral" },
};

const CARRIER_STATUS: Record<string, Label> = {
  deliv: { label: "Delivered", tone: "good" },
  ofd: { label: "Out for delivery", tone: "progress" },
  otw: { label: "On the way", tone: "progress" },
  intr: { label: "In transit", tone: "progress" },
  have: { label: "Picked up", tone: "progress" },
  lblc: { label: "Label created", tone: "neutral" },
  delay: { label: "Weather delay", tone: "warn" },
  dlyd: { label: "Delayed", tone: "warn" },
  attm: { label: "Delivery attempted", tone: "warn" },
  exc: { label: "Exception", tone: "bad" },
  rts: { label: "Returned to sender", tone: "bad" },
  other: { label: "See carrier", tone: "neutral" },
};

const ACCOUNT_TYPE: Record<string, Label> = {
  IwXDZ: { label: "VA", tone: "info" },
  kTmo4: { label: "GSA", tone: "info" },
  aEQDI: { label: "Private", tone: "info" },
  I9Zi1: { label: "SUMA", tone: "info" },
  sRNcU: { label: "Medical Office", tone: "info" },
};

function lookup(map: Record<string, Label>, code: string | null | undefined): Label | null {
  if (!code) return null;
  return map[code] ?? { label: code, tone: "neutral" };
}

export const orderStatus = (c?: string | null) => lookup(ORDER_STATUS, c);
export const deliveryStatus = (c?: string | null) => lookup(DELIVERY_STATUS, c);
export const lineStatus = (c?: string | null) => lookup(LINE_STATUS, c);
export const carrierLabel = (c?: string | null) => lookup(CARRIER, c);
export const carrierStatus = (c?: string | null) => lookup(CARRIER_STATUS, c);
export const accountType = (c?: string | null) => lookup(ACCOUNT_TYPE, c);

/**
 * An order can link several invoices. Paid only when every non-void one is
 * paid; otherwise the least-advanced state wins.
 */
export function paymentStatus(codes: readonly string[] | null | undefined, invoiced: boolean | null): Label {
  const live = (codes ?? []).filter((c) => c !== "x15cS");
  if (live.length === 0) {
    return invoiced ? { label: "Invoiced", tone: "info" } : { label: "Not invoiced yet", tone: "neutral" };
  }
  if (live.every((c) => c === "complete")) return PAYMENT_STATUS.complete;
  if (live.includes("backlog")) return PAYMENT_STATUS.backlog;
  if (live.includes("NAEkp")) return PAYMENT_STATUS.NAEkp;
  return lookup(PAYMENT_STATUS, live[0])!;
}

/** Public tracking URL for a number, by carrier code or number shape. */
export function trackingUrl(trackingNumber: string, carrier?: string | null): string | null {
  const n = trackingNumber.trim();
  if (!/^[A-Za-z0-9]{8,40}$/.test(n)) return null;
  const enc = encodeURIComponent(n);
  const c = carrier ?? (/^1Z/i.test(n) ? "ups" : null);
  switch (c) {
    case "ups":
      return `https://www.ups.com/track?tracknum=${enc}`;
    case "fedex":
      return `https://www.fedex.com/fedextrack/?trknbr=${enc}`;
    case "usps":
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${enc}`;
    default:
      return null;
  }
}
