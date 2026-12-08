/**
 * Run the sync by hand.
 *   npm run sync                       incremental
 *   npm run sync -- --full             full reconcile
 *   npm run sync -- --full --account <smartsuite account record id>
 *                                      pull everything, keep only one account (step 2 of the build)
 */
import { parseArgs } from "node:util";
import { closeDb } from "../src/lib/db.ts";
import { runSync } from "../src/sync/run.ts";
import { isMain } from "./_main.ts";

if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: { full: { type: "boolean" }, account: { type: "string" } },
  });
  runSync({
    mode: values.full ? "full" : "incremental",
    accountId: values.account,
    log: (m) => console.log(m),
  })
    .then((r) => {
      console.log(JSON.stringify(r));
      if (!r.ok) process.exitCode = 1;
    })
    .finally(closeDb);
}
