/**
 * Review mode: a one-click sign-in as a sample buyer, so the portal can be
 * reviewed before Postmark and the SmartSuite key are set up.
 *
 * Allowed only when PORTAL_DEMO=1 AND every account in the database is a
 * sample one. The moment a real account is synced, this returns false and the
 * sign-in buttons disappear, even if PORTAL_DEMO is still set.
 */
import { sql } from "./db.ts";

export const DEMO_ACCOUNT_PREFIX = "Sample ";

export const DEMO_BUYERS = {
  va: { email: "buyer-a@example.com", label: "Sample VA Medical Center" },
  clinic: { email: "buyer-b@example.com", label: "Sample Private Clinic" },
} as const;

export type DemoBuyer = keyof typeof DEMO_BUYERS;

export function demoFlagOn(): boolean {
  return process.env.PORTAL_DEMO === "1";
}

export async function demoAllowed(): Promise<boolean> {
  if (!demoFlagOn()) return false;
  const [{ real }] = await sql()<{ real: number }[]>`
    SELECT count(*)::int AS real FROM accounts
    WHERE name IS NULL OR name NOT LIKE ${DEMO_ACCOUNT_PREFIX + "%"}`;
  return real === 0;
}
