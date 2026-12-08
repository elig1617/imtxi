import type { Metadata } from "next";
import { fmtStamp } from "@/components/format.ts";
import { Card, requireAdmin, Stat, th, theadCls } from "@/components/admin.tsx";
import { ConnectionTest } from "@/components/ConnectionTest.tsx";
import { SyncNow } from "@/components/SyncNow.tsx";
import { syncHealth } from "@/lib/admin.ts";

export const metadata: Metadata = { title: "Sync health" };

const LIVE_BEHIND_MIN = 90; // business hours: runs every 20 min

function ago(d: Date | null, now: number): string {
  if (!d) return "never";
  const m = Math.round((now - d.getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

function Check({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  return (
    <li className="flex items-start gap-2">
      <span aria-hidden className={ok ? "text-emerald-600" : "text-amber-600"}>{ok ? "✓" : "○"}</span>
      <span>
        <span className="font-medium">{label}</span>
        <span className="ml-1 text-ink-soft">{ok ? "set" : "not set"}</span>
        {hint && !ok && <span className="block text-xs text-ink-soft">{hint}</span>}
      </span>
    </li>
  );
}

export default async function AdminHome() {
  const admin = await requireAdmin();
  const h = await syncHealth(admin);
  const pct = h.budget > 0 ? Math.min(100, Math.round((h.used / h.budget) * 100)) : 100;
  const lastAt = h.lastOk?.finished_at ?? null;
  const behind = lastAt ? (h.now - lastAt.getTime()) / 60000 > LIVE_BEHIND_MIN : true;
  const failingNow = h.lastFailed && (!h.lastOk || h.lastFailed.started_at > h.lastOk.started_at);

  return (
    <>
      <h1 className="text-2xl font-semibold">Sync health</h1>
      <p className="mt-1 text-sm text-ink-soft">SmartSuite → portal mirror. Read-only: nothing here changes SmartSuite.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Last good sync" value={ago(lastAt, h.now)} hint={fmtStamp(lastAt)} tone={behind ? "warn" : "good"} />
        <Stat
          label="Latest run"
          value={h.runs[0] ? (h.runs[0].finished_at ? (h.runs[0].ok ? "OK" : "Failed") : "Running") : "—"}
          hint={h.runs[0] ? `${h.runs[0].mode} · ${ago(h.runs[0].started_at, h.now)}` : "no runs yet"}
          tone={failingNow ? "bad" : "good"}
        />
        <Stat
          label="API calls this month"
          value={`${h.used.toLocaleString()} / ${h.budget.toLocaleString()}`}
          hint={`${pct}% of the portal's budget. The sync pauses itself at 100%.`}
          tone={pct >= 90 ? "bad" : pct >= 70 ? "warn" : "good"}
        />
        <Stat label="Customers with access" value={h.invites} hint={`${h.sessions} signed in right now`} />
      </div>

      <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="API budget used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full ${pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
      </div>

      {failingNow && h.lastFailed && (
        <p role="alert" className="mt-6 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <span className="font-semibold">Last run failed ({fmtStamp(h.lastFailed.started_at)}):</span> {h.lastFailed.error ?? "no message"}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Mirrored records" className="lg:col-span-2">
          <table className="min-w-full text-sm">
            <thead className={theadCls}>
              <tr><th className={th}>Table</th><th className={`${th} text-right`}>Records</th><th className={`${th} text-right`}>Deleted in SmartSuite</th><th className={th}>Changes seen up to</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {h.tables.map((t) => (
                <tr key={t.name}>
                  <td className={`${th} font-medium`}>{t.name.replace("_", " ")}</td>
                  <td className={`${th} text-right tabular-nums`}>{t.live.toLocaleString()}</td>
                  <td className={`${th} text-right tabular-nums text-ink-soft`}>{t.deleted.toLocaleString()}</td>
                  <td className={`${th} text-ink-soft`}>{fmtStamp(h.watermarks.get(t.name) ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Settings (Netlify)">
          <ul className="space-y-2 text-sm">
            <Check ok={h.config.smartsuiteKey} label="SmartSuite API key" hint="The rotated key, entered by you in Netlify." />
            <Check ok={h.config.workspace} label="SmartSuite workspace" />
            <Check ok={h.config.postmark} label="Postmark email" hint="Needed to send sign-in links." />
            <Check ok={h.config.syncSecret} label="Nightly sync secret" />
            <Check ok={h.config.appUrl} label="Portal URL" />
          </ul>
          <p className="mt-3 text-xs text-ink-soft">
            Shows only whether each is present. Keys are entered in Netlify → Environment variables, never here.
          </p>
          {h.config.staffCode && (
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="font-semibold">Staff sign-in code is ON.</span> Delete STAFF_SIGNIN_CODE in Netlify before
              inviting customers.
            </p>
          )}
          {h.config.reviewMode && (
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">Review mode is on: sample data, and the sync does not run.</p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="SmartSuite connection test">
          <ConnectionTest />
        </Card>
        <Card title="Run sync now">
          <SyncNow
            disabledReason={
              h.config.reviewMode
                ? "Off in review mode: the portal holds sample data. It switches on when review mode is turned off."
                : !h.config.syncSecret
                  ? "SYNC_TRIGGER_SECRET is not set in Netlify."
                  : undefined
            }
          />
        </Card>
      </div>

      <Card title="Recent runs" className="mt-6 overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className={theadCls}>
            <tr>
              <th className={th}>Started</th><th className={th}>Mode</th><th className={th}>Result</th>
              <th className={`${th} text-right`}>API calls</th><th className={`${th} text-right`}>Written</th>
              <th className={`${th} text-right`}>Deleted</th><th className={th}>Took</th><th className={th}>Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {h.runs.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">No sync has run yet.</td></tr>}
            {h.runs.map((r) => (
              <tr key={r.id}>
                <td className={`${th} whitespace-nowrap`}>{fmtStamp(r.started_at)}</td>
                <td className={th}>{r.mode === "connection-test" ? "connection test" : r.mode}</td>
                <td className={th}>
                  {!r.finished_at ? <span className="text-sky-700">running</span> : r.ok ? <span className="text-emerald-700">OK</span> : r.error?.includes("skipped") ? <span className="text-amber-700">skipped</span> : <span className="font-medium text-rose-700">failed</span>}
                </td>
                <td className={`${th} text-right tabular-nums`}>{r.api_calls ?? 0}</td>
                <td className={`${th} text-right tabular-nums`}>{r.rows_upserted ?? 0}</td>
                <td className={`${th} text-right tabular-nums`}>{r.rows_deleted ?? 0}</td>
                <td className={`${th} whitespace-nowrap text-ink-soft`}>{r.finished_at ? `${Math.max(0, Math.round((r.finished_at.getTime() - r.started_at.getTime()) / 1000))} s` : "—"}</td>
                <td className={`${th} max-w-md text-xs text-ink-soft`}>{r.error ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
