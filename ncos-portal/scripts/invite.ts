/**
 * Manage who may log in. Being a SmartSuite Contact is not enough on its own.
 *   npm run invite -- add buyer@va.gov --by "Eli" [--note "Fargo pilot"]
 *   npm run invite -- revoke buyer@va.gov
 *   npm run invite -- list
 * Revoking also ends that person's open sessions.
 */
import { parseArgs } from "node:util";
import { closeDb, sql } from "../src/lib/db.ts";
import { isMain } from "./_main.ts";

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { by: { type: "string" }, note: { type: "string" } },
  });
  const [cmd, rawEmail] = positionals;
  const db = sql();
  const email = rawEmail?.trim().toLowerCase();
  if (cmd === "list") {
    const rows = await db`
      SELECT i.email, i.invited_by, i.invited_at, i.revoked_at, i.note,
             (SELECT count(*) FROM contacts c WHERE c.email = i.email AND c.deleted_at IS NULL)::int AS contacts,
             (SELECT array_agg(DISTINCT a.name) FROM contacts c JOIN accounts a ON a.id = ANY(c.account_ids)
               WHERE c.email = i.email AND c.deleted_at IS NULL) AS accounts
      FROM portal_invites i ORDER BY i.invited_at`;
    console.table(rows);
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Give a valid email");
  if (cmd === "add") {
    if (!values.by) throw new Error("--by <your name> is required (audit trail)");
    await db`
      INSERT INTO portal_invites (email, invited_by, note) VALUES (${email}, ${values.by}, ${values.note ?? null})
      ON CONFLICT (email) DO UPDATE SET revoked_at = NULL, invited_by = EXCLUDED.invited_by,
        invited_at = now(), note = EXCLUDED.note`;
    const [c] = await db`SELECT account_ids FROM contacts WHERE email = ${email} AND deleted_at IS NULL`;
    console.log(`Invited ${email}.`);
    if (!c) console.log("Warning: no synced SmartSuite Contact has this email yet; they cannot log in until one does.");
  } else if (cmd === "revoke") {
    await db`UPDATE portal_invites SET revoked_at = now() WHERE email = ${email}`;
    const s = await db`UPDATE sessions SET revoked_at = now() WHERE email = ${email} AND revoked_at IS NULL RETURNING 1`;
    console.log(`Revoked ${email}; ended ${s.length} session(s).`);
  } else {
    throw new Error("Usage: invite add|revoke|list");
  }
}

if (isMain(import.meta.url)) {
  main()
    .catch((e) => {
      console.error(e.message ?? e);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
