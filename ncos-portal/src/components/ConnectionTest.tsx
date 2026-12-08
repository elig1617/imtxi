"use client";

import { useActionState } from "react";
import { testConnectionAction } from "@/app/admin/actions.ts";
import type { ConnectionTestResult } from "@/sync/check.ts";

const LABEL: Record<string, string> = {
  accounts: "Accounts",
  contacts: "Contacts",
  products: "Products",
  orders: "Customer Orders",
  line_items: "Order line items",
  shipments: "Shipments",
};

export function ConnectionTest() {
  const [result, action, pending] = useActionState<ConnectionTestResult | null, FormData>(testConnectionAction, null);

  return (
    <div>
      <p className="text-sm text-ink-soft">
        Reads the 20 most recently changed records of each table and checks the fields the portal uses. About 6 SmartSuite calls.
        Shows counts only, never record contents, and stores nothing.
      </p>
      <form action={action} className="mt-3">
        <button
          disabled={pending}
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-strong disabled:opacity-60"
        >
          {pending ? "Testing…" : "Test SmartSuite connection"}
        </button>
      </form>

      {result && (
        <div className="mt-4 text-sm" role="status" aria-live="polite">
          {result.reason ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{result.reason}</p>
          ) : (
            <>
              <p className={`font-semibold ${result.ok ? "text-emerald-700" : "text-rose-700"}`}>
                {result.ok ? "Connected. Every table answered." : "Some tables failed. Details below."}
                <span className="ml-2 font-normal text-ink-soft">{result.apiCalls} API calls</span>
              </p>
              <ul className="mt-3 space-y-3">
                {result.tables.map((t) => {
                  const empty = t.fields.filter((f) => f.filled === 0 && !t.missing.includes(f.slug));
                  return (
                    <li key={t.table} className="rounded-md border border-line p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          <span aria-hidden className={t.ok ? "text-emerald-600" : "text-rose-600"}>{t.ok ? "✓ " : "✗ "}</span>
                          {LABEL[t.table] ?? t.table}
                        </span>
                        <span className="text-xs text-ink-soft">
                          {t.returned} records read{t.projected !== t.returned ? `, ${t.returned - t.projected} unreadable` : ""}
                        </span>
                      </div>
                      {t.error && <p className="mt-1 text-rose-700">{t.error}</p>}
                      {t.missing.length > 0 && (
                        <p className="mt-1 text-amber-800">
                          Fields not found in SmartSuite: <span className="font-mono text-xs">{t.missing.join(", ")}</span>
                        </p>
                      )}
                      {empty.length > 0 && (
                        <p className="mt-1 text-xs text-ink-soft">
                          Empty on all {t.returned} records read: {empty.map((f) => f.column).join(", ")}
                        </p>
                      )}
                      {t.ok && t.returned === 0 && <p className="mt-1 text-amber-800">The table answered but returned no records.</p>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
