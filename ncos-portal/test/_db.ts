/** Test database helper: a fresh, migrated schema per test file. */
import { closeDb, sql } from "../src/lib/db.ts";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5433/ncos_portal_test";

export async function freshDb(): Promise<void> {
  process.env.DATABASE_URL = TEST_DB;
  const db = sql();
  await db.unsafe(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  const { migrate } = await import("../scripts/migrate.ts");
  await migrate();
}

export { closeDb, sql };
