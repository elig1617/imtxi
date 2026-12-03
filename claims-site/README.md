# ClaimOwed concept site + client portal

"ClaimOwed" is a placeholder name. Not a licensed firm yet. Upload test documents only.

## What's here
- `public/`: the marketing site (`index.html`, hash-routed tools) and the **client portal** at `/portal/`.
- `src/portal.js`: portal front end, bundled to `public/portal/portal.js` by `npm run build`.
- `netlify/functions/`: the API (Netlify Functions, TypeScript).
- `lib/`: shared server code (`server.mts` for auth, DB and helpers; `review.mts` for the AI review).
- `netlify/database/migrations/`: Postgres schema, applied automatically on deploy.

## How it works
| Piece | Netlify feature | Notes |
|---|---|---|
| Login | Netlify Identity (`@netlify/identity`) | Roles: `client` (default), `adjuster`, `admin`, set at signup by `identity.mts` from the `ADJUSTER_EMAILS` / `ADMIN_EMAILS` env vars. A role change applies on the user's next login or token refresh, not immediately. |
| Data | Netlify Database (Postgres) | Tables: `claims`, `documents`, `reviews`, `messages`, `events` (audit log). |
| Files | Netlify Blobs, store `claim-files` | Uploaded in 3.5 MB chunks (function request limit). Files up to 19 MB. Read only through the auth-checked `/api/documents/:id`. |
| AI review | Netlify AI Gateway → Claude | Background function (up to 15 min). Reads PDFs, photos and text; returns a structured review; a licensed adjuster approves it. Model set by `CLAIMS_AI_MODEL` (default `claude-opus-5-5`). |

## API
| Method & path | Who | What |
|---|---|---|
| `GET /api/me` | signed in | Role and upload limits |
| `GET/POST /api/claims` | client: own claims; staff: all | List / create |
| `GET/PATCH /api/claims/:id` | owner or staff | Full file: documents, reviews, messages, history. Only staff change stage/assignee |
| `POST /api/claims/:id/documents` → `PUT /api/documents/:id/chunks/:n` → `POST /api/documents/:id/complete` | owner or staff | Chunked upload |
| `GET/DELETE /api/documents/:id` | owner or staff | View/download, delete |
| `POST /api/claims/:id/reviews` then `POST /api/review-run` | owner or staff | Queue and run an AI review (10 per claim per day for clients) |
| `GET/PATCH /api/reviews/:id` | owner or staff; PATCH is staff only | Poll status; approve and add a note |
| `POST /api/claims/:id/messages` | owner or staff | Message thread |

## One-time setup (Netlify dashboard)
1. **Enable Identity:** Project → Identity → Enable. Registration can stay Open.
2. **Make yourself an adjuster:** set env var `ADJUSTER_EMAILS` (or `ADMIN_EMAILS`) to a comma-separated email list, scoped to Functions, then redeploy. This applies to accounts created afterwards. For an existing account, edit its roles in Identity → Users, then log out and in.

## Local dev
```bash
npm install
npm run build
npm run typecheck
```
Identity does not run under `netlify dev`, so test logins on a deploy.
