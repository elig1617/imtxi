"use client";

import { useActionState, useState } from "react";
import { startSyncAction } from "@/app/admin/actions.ts";
import type { StartSyncResult } from "@/lib/admin.ts";

export function SyncNow({ disabledReason }: { disabledReason?: string }) {
  const [result, action, pending] = useActionState<StartSyncResult | null, FormData>(startSyncAction, null);
  const [scope, setScope] = useState<"full" | "account">("full");

  return (
    <div>
      <p className="text-sm text-ink-soft">
        Pulls from SmartSuite now instead of waiting for the schedule (every 20 min on business days, full each night).
      </p>
      {disabledReason ? (
        <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{disabledReason}</p>
      ) : (
        <form action={action} className="mt-3 space-y-3 text-sm">
          <fieldset className="space-y-2">
            <legend className="sr-only">What to sync</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="scope" value="full" checked={scope === "full"} onChange={() => setScope("full")} />
              Everything (about 80 SmartSuite calls)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="scope" value="account" checked={scope === "account"} onChange={() => setScope("account")} />
              One account only (a first check)
            </label>
          </fieldset>
          {scope === "account" && (
            <label className="block">
              <span className="mb-1 block font-medium">SmartSuite account record id</span>
              <input name="accountId" required maxLength={64} pattern="[A-Za-z0-9]{6,64}" placeholder="e.g. 6a6aacd9…"
                className="w-full rounded-md border border-line bg-white px-3 py-2 font-mono shadow-sm" />
              <span className="mt-1 block text-xs text-ink-soft">The id at the end of the account&apos;s SmartSuite URL.</span>
            </label>
          )}
          <button disabled={pending} className="rounded-md bg-brand px-4 py-2 font-medium text-white hover:bg-brand-strong disabled:opacity-60">
            {pending ? "Starting…" : "Run sync now"}
          </button>
        </form>
      )}
      {result && (
        <p role="status" className={`mt-3 rounded-md px-3 py-2 text-sm ${result.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
