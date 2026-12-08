/** Applies db/migrations/*.sql in name order, once each. */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { closeDb, sql } from "../src/lib/db.ts";
import { isMain } from "./_main.ts";

const dir = join(import.meta.dirname, "..", "db", "migrations");

export async function migrate(): Promise<string[]> {
  const db = sql();
  await db`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set((await db<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const text = await readFile(join(dir, f), "utf8");
    await db.begin(async (tx) => {
      await tx.unsafe(text.replace(/CREATE TABLE schema_migrations[\s\S]*?\);/, ""));
      await tx`INSERT INTO schema_migrations (name) VALUES (${f})`;
    });
    applied.push(f);
  }
  return applied;
}

if (isMain(import.meta.url)) {
  migrate()
    .then((a) => console.log(a.length ? `Applied: ${a.join(", ")}` : "Up to date"))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
