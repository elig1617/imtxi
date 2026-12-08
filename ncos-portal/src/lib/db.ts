/**
 * Postgres connection. Shared by the web app, the sync and the scripts.
 * Reads DATABASE_URL, or NETLIFY_DB_URL (Netlify Database, provisioned because
 * @netlify/database is a dependency), or the legacy NETLIFY_DATABASE_URL.
 */
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;

const g = globalThis as unknown as { __ncosSql?: Sql };

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL || process.env.NETLIFY_DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL (or NETLIFY_DB_URL) is not set");
  return url;
}

export function sql(): Sql {
  if (!g.__ncosSql) {
    const url = databaseUrl();
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    g.__ncosSql = postgres(url, {
      max: Number(process.env.DB_POOL_MAX ?? 5),
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: local ? false : "require",
      prepare: false, // safe behind Neon's pgbouncer pooler
      onnotice: () => {},
    });
  }
  return g.__ncosSql;
}

export async function closeDb(): Promise<void> {
  if (g.__ncosSql) {
    await g.__ncosSql.end({ timeout: 5 });
    g.__ncosSql = undefined;
  }
}
