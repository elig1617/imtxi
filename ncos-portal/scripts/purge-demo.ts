/**
 * Removes the sample data that review mode loaded (scripts/seed-demo.ts),
 * and nothing else. Runs on every build where PORTAL_DEMO is not "1", so it
 * must be safe to repeat: after the first time it finds nothing.
 *
 *   npm run db:purge-demo
 */
import { DEMO_ADMIN } from "../src/lib/admins.ts";
import { DEMO_BUYERS } from "../src/lib/demo.ts";
import { closeDb, sql } from "../src/lib/db.ts";
import { DEMO, DEMO_CONTACT_SEEDS, DEMO_PRODUCT_SEEDS, id } from "./seed-demo.ts";
import { isMain } from "./_main.ts";

export async function purgeDemo(): Promise<Record<string, number>> {
  const db = sql();
  const accounts = [DEMO.accountA, DEMO.accountB];
  const emails = [DEMO.emailA, DEMO.emailB, DEMO.emailNotInvited, DEMO_ADMIN.email, ...Object.values(DEMO_BUYERS).map((b) => b.email)];
  const counts: Record<string, number> = {};
  await db.begin(async (tx) => {
    // Sample account ids are sha1-derived; no SmartSuite record can share them.
    const orderIds = (await tx<{ id: string }[]>`SELECT id FROM orders WHERE account_id = ANY(${accounts}::text[])`).map((r) => r.id);
    counts.line_items = (await tx`DELETE FROM line_items WHERE order_id = ANY(${orderIds}::text[]) RETURNING id`).length;
    counts.shipments = (await tx`DELETE FROM shipments WHERE order_id = ANY(${orderIds}::text[]) RETURNING id`).length;
    counts.orders = (await tx`DELETE FROM orders WHERE id = ANY(${orderIds}::text[]) RETURNING id`).length;
    counts.contacts = (await tx`DELETE FROM contacts WHERE id = ANY(${DEMO_CONTACT_SEEDS.map(id)}::text[]) RETURNING id`).length;
    counts.products = (await tx`DELETE FROM products WHERE id = ANY(${DEMO_PRODUCT_SEEDS.map(id)}::text[]) RETURNING id`).length;
    counts.accounts = (await tx`DELETE FROM accounts WHERE id = ANY(${accounts}::text[]) RETURNING id`).length;
    counts.invites = (await tx`DELETE FROM portal_invites WHERE lower(email::text) = ANY(${emails}::text[]) RETURNING email`).length;
    counts.sessions = (await tx`
      UPDATE sessions SET revoked_at = now() WHERE lower(email::text) = ANY(${emails}::text[]) AND revoked_at IS NULL RETURNING email`).length;
    counts.sync_runs = (await tx`DELETE FROM sync_runs WHERE mode = 'demo-seed' RETURNING id`).length;
  });
  return counts;
}

if (isMain(import.meta.url)) {
  purgeDemo()
    .then((c) => {
      const n = Object.values(c).reduce((a, b) => a + b, 0);
      console.log(n ? `Sample data removed: ${JSON.stringify(c)}` : "No sample data present");
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
