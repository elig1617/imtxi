/**
 * Fills a LOCAL/DEV database with obviously fake data so the portal can be
 * run and tested without SmartSuite. Refuses to run if real data is present.
 *
 *   npm run db:seed-demo
 *
 * Accounts:  A "Sample VA Medical Center"  (buyer-a@example.com, invited)
 *            B "Sample Private Clinic"     (buyer-b@example.com, invited)
 * Contact on A that is NOT invited:        not-invited@example.com
 */
import { createHash } from "node:crypto";
import { TABLES } from "../src/lib/allowlist.ts";
import { closeDb, sql } from "../src/lib/db.ts";
import type { ProjectedRecord } from "../src/sync/normalize.ts";
import { upsert } from "../src/sync/run.ts";
import { isMain } from "./_main.ts";

export const DEMO_PRODUCT_SEEDS = ["p1", "p2", "p3", "p4"];
export const DEMO_CONTACT_SEEDS = ["c-a", "c-b", "c-x"];

export const DEMO = {
  accountA: id("acct-a"),
  accountB: id("acct-b"),
  emailA: "buyer-a@example.com",
  emailB: "buyer-b@example.com",
  emailNotInvited: "not-invited@example.com",
};

/** Deterministic id for a seeded row; scripts/purge-demo.ts uses it to find them again. */
export function id(seed: string): string {
  return createHash("sha1").update(`demo:${seed}`).digest("hex").slice(0, 24);
}

const spec = (n: string) => TABLES.find((t) => t.name === n)!;
const rec = (rid: string, row: ProjectedRecord["row"]): ProjectedRecord => ({ id: rid, updatedAt: new Date(), row });

function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export async function seedDemo(): Promise<void> {
  const db = sql();
  const [{ real }] = await db<{ real: number }[]>`
    SELECT count(*)::int AS real FROM accounts WHERE name NOT LIKE 'Sample %'`;
  if (real > 0) throw new Error("This database holds real accounts. Refusing to seed demo data.");

  await upsert(spec("accounts"), [
    rec(DEMO.accountA, { name: "Sample VA Medical Center", company: "Sample VA", account_type: "IwXDZ", account_number: "DEMO-100", station_id: "999" }),
    rec(DEMO.accountB, { name: "Sample Private Clinic", company: "Sample Clinic LLC", account_type: "aEQDI", account_number: "DEMO-200", station_id: null }),
  ]);
  await upsert(spec("contacts"), [
    rec(id("c-a"), { email: DEMO.emailA, account_ids: [DEMO.accountA] }),
    rec(id("c-b"), { email: DEMO.emailB, account_ids: [DEMO.accountB] }),
    rec(id("c-x"), { email: DEMO.emailNotInvited, account_ids: [DEMO.accountA] }),
  ]);
  const products = [
    ["p1", "DEMO-WRIST-L", "Wrist brace, left, large"],
    ["p2", "DEMO-KNEE-M", "Hinged knee brace, medium"],
    ["p3", "DEMO-ANKLE-S", "Ankle stabilizer, small"],
    ["p4", "DEMO-BACK-XL", "Lumbar support, XL"],
  ] as const;
  // Keep in step with DEMO_PRODUCT_SEEDS / DEMO_CONTACT_SEEDS below (purge).
  await upsert(spec("products"), products.map(([k, name]) => rec(id(k), { name })));

  type O = {
    k: string; acct: string; po: string; ago: number; status: string; stage: string; delivery: string;
    invoiced: boolean; pay: string[] | null; paidAgo?: number; deliveredAgo?: number; lines: [string, number, number, string][];
    ship?: { trk: string; carrier: string; shipAgo: number; status: string; delivAgo?: number }[]; fee?: number; shipping?: number;
  };
  const COMPLETE = "fe55e581-34d9-4ed5-84d1-c0664de837d3";
  const orders: O[] = [
    { k: "a1", acct: DEMO.accountA, po: "999-D10001", ago: 40, status: COMPLETE, stage: "paid", delivery: "ready_for_review", invoiced: true, pay: ["complete"], paidAgo: 20, deliveredAgo: 34,
      lines: [["p1", 2, 24.81, "ready_for_review"]], fee: 18.6,
      ship: [{ trk: "1ZDEMO0000000000A1", carrier: "ups", shipAgo: 37, status: "deliv", delivAgo: 34 }] },
    { k: "a2", acct: DEMO.accountA, po: "999-D10002", ago: 12, status: "invoicedpendingpay", stage: "invoiced", delivery: "ready_for_review", invoiced: true, pay: ["NAEkp"], deliveredAgo: 6,
      lines: [["p2", 1, 132.5, "ready_for_review"], ["p3", 3, 19.95, "ready_for_review"]],
      ship: [{ trk: "1ZDEMO0000000000A2", carrier: "ups", shipAgo: 9, status: "deliv", delivAgo: 6 }] },
    { k: "a3", acct: DEMO.accountA, po: "999-D10003", ago: 4, status: "8hY9B", stage: "partial", delivery: "in_progress", invoiced: false, pay: null,
      lines: [["p4", 1, 88, "ready_for_review"], ["p1", 1, 24.81, "cy8wZ"]],
      ship: [{ trk: "1ZDEMO0000000000A3", carrier: "ups", shipAgo: 2, status: "intr" }] },
    { k: "a4", acct: DEMO.accountA, po: "999-D10004", ago: 1, status: "in_progress", stage: "ordered", delivery: "backlog", invoiced: false, pay: null,
      lines: [["p2", 2, 132.5, "in_progress"]] },
    { k: "b1", acct: DEMO.accountB, po: "CLINIC-5001", ago: 25, status: COMPLETE, stage: "paid", delivery: "ready_for_review", invoiced: true, pay: ["complete"], paidAgo: 10, deliveredAgo: 21,
      lines: [["p3", 10, 17.5, "ready_for_review"]], shipping: 14.2,
      ship: [{ trk: "777700000000", carrier: "fedex", shipAgo: 23, status: "deliv", delivAgo: 21 }] },
    { k: "b2", acct: DEMO.accountB, po: "CLINIC-5002", ago: 3, status: "ready_for_review", stage: "ordered", delivery: "backlog", invoiced: false, pay: null,
      lines: [["p4", 4, 79, "backlog"]] },
  ];

  const orderRecs: ProjectedRecord[] = [];
  const lineRecs: ProjectedRecord[] = [];
  const shipRecs: ProjectedRecord[] = [];
  for (const o of orders) {
    const subtotal = o.lines.reduce((s, [, q, p, st]) => (["complete", "QeqOz", "mDstl"].includes(st) ? s : s + q * p), 0);
    const total = subtotal + (o.fee ?? 0) + (o.shipping ?? 0);
    const trks = (o.ship ?? []).map((s) => s.trk);
    orderRecs.push(rec(id(o.k), {
      po_number: o.po, account_id: o.acct, order_date: daysAgo(o.ago), order_status: o.status, stage: o.stage,
      delivery_status: o.delivery, subtotal, shipping_charge: o.shipping ?? 0, small_order_fee: o.fee ?? 0, total,
      invoiced: o.invoiced, invoice_numbers: o.invoiced ? [`INV-${o.po}`] : null, payment_statuses: o.pay,
      paid_date: o.paidAgo ? daysAgo(o.paidAgo) : null, delivered_on: o.deliveredAgo ? daysAgo(o.deliveredAgo) : null,
      tracking_numbers: trks.length ? trks : null, gsa_order_number: null,
    }));
    o.lines.forEach(([p, q, price, st], i) => {
      const prod = products.find(([k]) => k === p)!;
      lineRecs.push(rec(id(`${o.k}-l${i}`), {
        order_id: id(o.k), product_id: id(p), product_description: [prod[2]], quantity: q, unit_price: price, line_status: st,
      }));
    });
    (o.ship ?? []).forEach((s, i) => {
      shipRecs.push(rec(id(`${o.k}-s${i}`), {
        tracking_number: s.trk, order_id: id(o.k), carrier: s.carrier, ship_date: daysAgo(s.shipAgo),
        carrier_status: s.status, delivery_date: s.delivAgo ? daysAgo(s.delivAgo) : null,
      }));
    });
  }
  await upsert(spec("orders"), orderRecs);
  await upsert(spec("line_items"), lineRecs);
  await upsert(spec("shipments"), shipRecs);

  await db`
    INSERT INTO portal_invites (email, invited_by, note) VALUES
      (${DEMO.emailA}, 'demo seed', 'Sample account A'),
      (${DEMO.emailB}, 'demo seed', 'Sample account B')
    ON CONFLICT (email) DO UPDATE SET revoked_at = NULL`;
  await db`INSERT INTO sync_runs (mode, finished_at, ok) VALUES ('demo-seed', now(), true)`;
}

if (isMain(import.meta.url)) {
  seedDemo()
    .then(() => console.log("Demo data loaded. Sign in as buyer-a@example.com or buyer-b@example.com."))
    .catch((e) => {
      console.error(e.message ?? e);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
