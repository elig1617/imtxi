# NCOS Customer Portal

A read-only, logged-in portal where a Northcoast Orthopedic Sales customer sees
their own orders, delivery status, tracking and payment status.

![Orders](docs/screenshots/2-orders.png)

| Login | Order detail | Mobile |
|---|---|---|
| ![](docs/screenshots/1-login.png) | ![](docs/screenshots/3-order-detail.png) | ![](docs/screenshots/4-order-detail-mobile.png) |

*(Screenshots use the fake demo data from `npm run db:seed-demo`.)*

## How it works

```
SmartSuite ──(sync, allow-listed fields only)──▶ Postgres mirror ──▶ Next.js pages
   ▲                                                                   ▲
   └── only the sync functions hold the API key        browser never talks to SmartSuite
```

| Piece | Where |
|---|---|
| **Field allow-list.** The only place that decides what may leave SmartSuite | `src/lib/allowlist.ts` |
| Schema (columns = allow-list, enforced by a test) | `db/migrations/001_init.sql` |
| SmartSuite client (all REST API assumptions live here) | `src/sync/smartsuite.ts` |
| Projection + value parsing | `src/sync/normalize.ts` |
| Sync runner (incremental / full / single-account) | `src/sync/run.ts` |
| Scheduled functions | `netlify/functions/` |
| Magic-link auth + sessions | `src/lib/auth.ts` |
| Every read query (all take a `Viewer`, none take an account id) | `src/lib/data.ts` |
| Pages | `src/app/` |
| Admin identity (`PORTAL_ADMIN_EMAILS`) | `src/lib/admins.ts` |
| Admin-only queries (all take an `AdminViewer`) | `src/lib/admin.ts` |
| Admin pages | `src/app/admin/` |

## Where this differs from the build plan, and why

These came out of checking the plan against the **live** SmartSuite schema on 8 Dec 2026.

1. **Ship-To is NOT shown.** The plan suggested showing `Shipping To` (`s2a8cc793d`).
   Customer Orders has a *Ship To Type* field whose options include **"Veteran (home
   delivery)"**, so `Shipping To`, `Shipping Address` and `Attention To` can hold a
   veteran's name and home address. All three are on the forbidden list.
2. **Shipments also carry veteran data.** Receiver name, address, phone, email,
   signature and delivery photo. All forbidden. Only tracking number, carrier,
   dates and carrier status are synced.
3. **Being a Contact is not enough to log in. There is an invite list.**
   Some Contacts are veterans themselves (VA orders list the patient as the
   Contact in `LAST, FIRST MI` form). With account-wide visibility, any Contact
   linked to "VA Fargo" could otherwise see every VA Fargo order. Login requires
   **both** a synced Contact with that email **and** an entry in `portal_invites`,
   which you control (`npm run invite`). Nothing changes in SmartSuite.
4. **Contacts sync only email + account links.** No name and no phone, for the same reason.
5. **A Contact can belong to several Accounts** (`s7b2a28d80` is multi-link). The
   portal shows all of them and adds an Account column when there is more than one.
6. **API quota.** The plan's "~20 calls every 10 minutes" works out to ~86,000
   calls/month against a 100k plan Make already nearly fills. Instead:
   - order/line/shipment/contact changes every **20 min, business hours, Mon–Fri**
   - accounts and products only in the **nightly** full reconcile
   - a hard **monthly budget** (`SYNC_MONTHLY_CALL_BUDGET`, default 12,000). The
     sync skips itself once it is reached.
   Expected use: roughly 5–8k calls/month. Check `sync_runs.api_calls` after the first week.
7. **Nightly reconcile runs as a background function.** ~1,100 orders is ~70
   pages, too long for a 30-second scheduled function.
8. **Sign-in links need a button press.** Outlook Safe Links and similar
   scanners open every link in an email; a one-click link would be used up
   before the person saw it.
9. **Soft-delete safety.** If a full pull returns under 80% of what the mirror
   holds, the reconcile refuses to mark anything deleted and records an error.

## Security properties (each one has a test)

- Card fields (`s64fce1a82`, the Contacts "Lookup" `sb3b739f73`), attachments,
  fax text, order notes and all veteran-identifying fields are in `FORBIDDEN`;
  the module refuses to load if one is added to an allow-list.
- The sync test feeds records **full of card numbers, veteran names and home
  addresses** and then searches the *entire database* for them. None get in.
- The schema test fails if any table has a column the allow-list doesn't name.
- Account A cannot see B by the list, search, filters, editing the order id in the
  URL (404, same as a non-existent id, and nothing in the raw HTML/RSC payload),
  forged/tampered cookies, or replayed/expired links.
- Revoking an invite, or re-pointing a Contact in SmartSuite, takes effect on the
  next request (access is re-checked every time, from the server-side session).
- Sign-in tokens and session ids are stored only as SHA-256 hashes. Links are
  single-use, 15 min. Sessions last 8 h and are revoked server-side on sign-out.
- The login form gives the same answer and timing for known and unknown emails;
  rate-limited per email (3 / 15 min) and IP (10 / 15 min).
- Pages are `Cache-Control: private, no-store`; CSP, `frame-ancestors 'none'`,
  `Referrer-Policy: same-origin`.
- `access_log` records logins, sign-outs, list views, order views and denied lookups.

**Honest caveat:** SmartSuite's REST list endpoint returns whole records, so
forbidden fields are present *in memory* during a sync, for the moment it takes
to project them. They are never stored, logged or passed on. If SmartSuite
supports field selection on that endpoint, add it in `smartsuite.ts`.

## Admin area (`/admin`)

For Northcoast staff. Admins sign in on the normal login page with a normal
emailed link and land on `/admin`. They do not need to be a SmartSuite Contact.

| Page | What it does |
|---|---|
| **Sync health** | Last good sync, recent runs and errors, SmartSuite API calls this month against the budget, row counts, and whether each Netlify setting is present (never its value) |
| **Accounts & orders** | Every account; open one to see its orders **exactly as its customers see them** (same screens), and who can sign in for it |
| **Customer access** | Give or revoke access (replaces `npm run invite`). Revoking also signs the person out immediately. Warns when an address has no SmartSuite Contact yet |
| **Audit log** | Sign-ins, list and order views, refused lookups, and every admin view and change, filterable by email and event |

- **Who is an admin** is set only by the Netlify variable `PORTAL_ADMIN_EMAILS`
  (comma separated; currently `elig@northcoastorthopedics.com`). No one can
  make someone an admin from inside the portal, and removing an address ends
  that admin's access on their next request.
- Everyone else, signed in or not, gets a plain 404 at `/admin`; a signed-in
  customer trying it is logged as `admin_denied`.
- Every admin page and action re-checks admin status itself (a server action
  is a public endpoint, whatever page it was rendered on).
- There is still no place to enter API keys. See "Going live".
- In review mode there is a **Sign in as NCOS admin (sample)** button
  (`admin@example.com`), which stops working the moment real data is synced.

![Admin: sync health](docs/screenshots/6-admin-sync-health.png)

| Account, customer view | Customer access | Audit log |
|---|---|---|
| ![](docs/screenshots/7-admin-account.png) | ![](docs/screenshots/8-admin-access.png) | ![](docs/screenshots/9-admin-audit.png) |

## Temporary staff sign-in code (until Postmark)

While `STAFF_SIGNIN_CODE` is set in Netlify (secret, at least 16 characters),
the login page shows a small **Staff sign-in with code** link. It accepts only
addresses in `PORTAL_ADMIN_EMAILS` with that code, and locks out an IP after 5
wrong tries (and everyone after 20 in an hour). It exists so Eli can demo real
data before email sign-in works. The admin page shows a warning while it is on.
**Delete `STAFF_SIGNIN_CODE` before inviting any customer.** Code:
`src/lib/staffcode.ts`.

## Testing the SmartSuite key (review site)

The admin Sync health page has a **Test SmartSuite connection** button. It
reads the 20 most recently changed records of each portal table (about 6 API calls), runs them
through the same field allow-list as the sync, and shows per table whether it
answered, how many records were read, and which expected fields are missing or
always empty. It never shows or stores record contents (only a `sync_runs`
row, so the calls count toward the budget), so it is safe in review mode and
the sample data and sample sign-in stay as they are. Code: `src/sync/check.ts`.

To put the key in:
1. Netlify → **ncos-portal-review** → Site configuration → Environment
   variables → **Add a variable** → Add a single variable.
2. Key `SMARTSUITE_API_KEY`; value = the key; tick **Contains secret values**;
   scope **Functions**; deploy context **Production**. (`SMARTSUITE_WORKSPACE_ID`
   is already set to `sf5kztt0`.)
3. Deploys → **Trigger deploy → Deploy project**. A new variable only applies
   to deploys made after it.
4. Sign in as the sample admin → Sync health → **Test SmartSuite connection**.

The review site is testing with the current key, which is also in the Make
scenarios. Rotate it (see "Going live") before any customer is invited.

## Run it locally

Needs Node 22+ and a Postgres.

```bash
npm install
cp .env.example .env.local        # set DATABASE_URL
npm run db:migrate
npm run db:seed-demo              # fake data: buyer-a@example.com / buyer-b@example.com
npm run dev
```

With no Postmark settings, the sign-in link is printed in the `npm run dev` console.

```bash
npm test          # unit + database tests (needs TEST_DATABASE_URL or the default local one)
npm run e2e       # isolation gate in a real browser, against a running build on :3100
```

The e2e suite expects the server started with
`PORTAL_DEMO=1 PORTAL_ADMIN_EMAILS=elig@northcoastorthopedics.com`.

## Going live: what Eli does

1. **Rotate the SmartSuite API key first.** The current one is in plain text in
   Make scenarios 6031457, 6083677, 6533446, 6535083, 6533477, 6983020. Generate a
   new key, re-point those scenarios, and give *only* the new one to the portal.
   Better still, a dedicated SmartSuite user with read-only access for the portal.
2. **Put the keys in Netlify, not in the code and not in chat.** Netlify →
   project → Site configuration → Environment variables → Add a variable.
   For each secret: tick **Contains secret values**, scope **Functions only**,
   deploy context **Production** only.
   | Variable | Value |
   |---|---|
   | `SMARTSUITE_API_KEY` | the new, rotated key (secret) |
   | `SMARTSUITE_WORKSPACE_ID` | `sf5kztt0` |
   | `POSTMARK_SERVER_TOKEN` | from Postmark (secret) |
   | `EMAIL_FROM` | e.g. `Northcoast Orthopedic Sales <portal@northcoastorthopedics.com>` |
   | `SYNC_TRIGGER_SECRET` | any long random string (secret) |
   | `APP_URL` | the portal's public URL |
   | `PORTAL_ADMIN_EMAILS` | `elig@northcoastorthopedics.com` (not secret; comma separate more) |
   There is deliberately no admin page for keys: a page that stores the
   SmartSuite key would put access to every order behind one web login.
   The database is Netlify Database: provisioned automatically because
   `@netlify/database` is a dependency; the app reads `NETLIFY_DB_URL`.
   **Remove `PORTAL_DEMO`** (see "Review mode" below).
3. **Postmark:** create a server, verify the sending domain (SPF/DKIM), use the
   transactional stream. Click/open tracking stays off (the code sets this).
4. **Turn review mode off:** delete `PORTAL_DEMO` and redeploy. The build
   then runs `npm run db:purge-demo`, which removes exactly the sample rows
   (`scripts/purge-demo.ts`) and nothing else. Do this only once Postmark works,
   since the sample sign-in buttons go away with it.
5. **First sync:** sign in as admin → Sync health → **Run sync now**. Pick
   "One account only" with the VA Fargo account record id for a first check,
   then "Everything". It runs in the background function (15 min limit) and
   shows up under Recent runs. Compare row counts with SmartSuite. From then
   on the schedule takes over. (`npm run sync -- --full [--account <id>]`
   does the same from a machine with the env vars.)
6. **Delete `STAFF_SIGNIN_CODE`** if it was set for the demo.
7. **Pilot invites (two accounts, one VA, one Private):** sign in as admin,
   then Customer access → Give access (or open the account and press
   "Give access" next to the right Contact). `npm run invite` still works too.
8. Spot-check ~12 orders' payment status against QuickBooks before telling
   customers the portal shows balances.

## Review mode (`PORTAL_DEMO=1`)

The review copy at https://ncos-portal-review.netlify.app runs with
`PORTAL_DEMO=1`:
- the build loads fake sample data (`scripts/seed-demo.ts`, which refuses to
  run on a database with real accounts);
- the login page offers one-click sign-in as a sample buyer or the sample
  admin, with no email needed;
- a banner says "Review copy: sample data only";
- the sync functions do nothing.

In review mode the admin's **Run sync now** is switched off. The connection
test still works.

The sample sign-in is allowed only while **every** account in the database is
a sample one (`src/lib/demo.ts`). The first real sync switches it off even if
`PORTAL_DEMO` was left on. To go live: delete `PORTAL_DEMO`, add the keys above,
redeploy, then run the first sync.

The Netlify project is behind **Netlify team login** (Project configuration →
Access & security → Visitor access), so only members of the `ncos` Netlify
team can open it.

## Moving this into its own repository

It was built in a folder on a branch of the `imtxi` repo only because the build
session could not create a new repo. To move it with its history:

```bash
git subtree split --prefix=ncos-portal -b ncos-portal-only
git push git@github.com:<you>/ncos-customer-portal.git ncos-portal-only:main
```
