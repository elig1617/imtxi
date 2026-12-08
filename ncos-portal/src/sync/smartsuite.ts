/**
 * Minimal SmartSuite REST client: list records of one table, page by page.
 *
 * Every assumption about the SmartSuite REST API lives in this file:
 *   POST {base}/api/v1/applications/{tableId}/records/list/?offset=&limit=
 *   headers  Authorization: Token <key>, Account-Id: <workspace id>
 *   body     { filter?, sort? }
 *   response { items: [...], total: n }
 * The first real sync against the new key confirms these (see README "First sync").
 *
 * The raw `items` are handed straight to `project()` and are not kept.
 */

export interface SmartSuiteConfig {
  apiKey: string;
  workspaceId: string;
  baseUrl?: string;
  /** Pause between pages, ms. Keeps us well under SmartSuite's per-second limit. */
  pageDelayMs?: number;
  /** Base wait after a 429 with no Retry-After, ms (default 5000). */
  backoffBaseMs?: number;
  fetchImpl?: typeof fetch;
}

export class RateLimitedError extends Error {
  retryAfterSeconds: number | null;
  constructor(retryAfterSeconds: number | null) {
    super(`SmartSuite rate limit (429)${retryAfterSeconds ? `, retry after ${retryAfterSeconds}s` : ""}`);
    this.name = "RateLimitedError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class SmartSuiteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "SmartSuiteError";
    this.status = status;
  }
}

export interface ListOptions {
  /** Only records with last_updated on or after this instant (date granularity on SmartSuite's side). */
  updatedSince?: Date;
  pageSize?: number;
  /** Newest first (the connection test). The sync reads oldest first, so its watermark only moves forward. */
  newestFirst?: boolean;
  /** Called once per HTTP request, for the sync_runs call counter. */
  onCall?: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function configFromEnv(): SmartSuiteConfig {
  const apiKey = process.env.SMARTSUITE_API_KEY;
  const workspaceId = process.env.SMARTSUITE_WORKSPACE_ID;
  if (!apiKey || !workspaceId) {
    throw new Error("SMARTSUITE_API_KEY and SMARTSUITE_WORKSPACE_ID must be set");
  }
  return { apiKey, workspaceId, baseUrl: process.env.SMARTSUITE_BASE_URL };
}

export function buildListBody(opts: ListOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {
    sort: [{ field: "last_updated", direction: opts.newestFirst ? "desc" : "asc" }],
  };
  if (opts.updatedSince) {
    body.filter = {
      operator: "and",
      fields: [
        {
          field: "last_updated",
          comparison: "is_on_or_after",
          value: {
            date_mode: "exact_date",
            date_mode_value: opts.updatedSince.toISOString().slice(0, 10),
          },
        },
      ],
    };
  }
  return body;
}

/**
 * Yields pages of raw records. Retries a 429 at most twice with backoff, then
 * throws RateLimitedError so the run stops instead of hammering the quota.
 */
export async function* listRecords(
  cfg: SmartSuiteConfig,
  tableId: string,
  opts: ListOptions = {},
): AsyncGenerator<unknown[]> {
  const base = (cfg.baseUrl ?? "https://app.smartsuite.com").replace(/\/$/, "");
  const limit = opts.pageSize ?? 100;
  const doFetch = cfg.fetchImpl ?? fetch;
  const body = JSON.stringify(buildListBody(opts));
  let offset = 0;

  for (let page = 0; page < 1000; page++) {
    const url = `${base}/api/v1/applications/${encodeURIComponent(tableId)}/records/list/?offset=${offset}&limit=${limit}`;
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      opts.onCall?.();
      res = await doFetch(url, {
        method: "POST",
        headers: {
          Authorization: `Token ${cfg.apiKey}`,
          "Account-Id": cfg.workspaceId,
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status !== 429) break;
      const ra = Number(res.headers.get("retry-after"));
      if (attempt === 2) throw new RateLimitedError(Number.isFinite(ra) && ra > 0 ? ra : null);
      await sleep(Math.min(60_000, (Number.isFinite(ra) && ra > 0 ? ra * 1000 : (cfg.backoffBaseMs ?? 5_000)) * (attempt + 1)));
    }
    if (!res || !res.ok) {
      // Do not echo the response body: it may contain record data.
      throw new SmartSuiteError(res?.status ?? 0, `SmartSuite list ${tableId} failed: HTTP ${res?.status}`);
    }
    const json = (await res.json()) as { items?: unknown[]; total?: number };
    const items = Array.isArray(json.items) ? json.items : [];
    yield items;
    offset += items.length;
    if (items.length < limit) return;
    if (typeof json.total === "number" && offset >= json.total) return;
    await sleep(cfg.pageDelayMs ?? 250);
  }
  throw new Error(`Pagination for ${tableId} did not terminate`);
}
