-- NCOS customer portal: initial schema.
--
-- Mirror tables have a column for each allow-listed field in
-- src/lib/allowlist.ts and nothing else, plus four bookkeeping columns:
--   id (SmartSuite record id), ss_updated_at, synced_at, deleted_at.
-- test/schema.test.ts fails if this drifts from the allow-list.

CREATE EXTENSION IF NOT EXISTS citext;

-- ── Mirror ─────────────────────────────────────────────────────────────────

CREATE TABLE accounts (
  id              text PRIMARY KEY,
  name            text,
  company         text,
  account_type    text,
  account_number  text,
  station_id      text,
  ss_updated_at   timestamptz,
  synced_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE TABLE contacts (
  id              text PRIMARY KEY,
  email           citext,
  account_ids     text[] NOT NULL DEFAULT '{}',
  ss_updated_at   timestamptz,
  synced_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
-- SmartSuite enforces unique email; not unique here so a transient
-- duplicate during an edit cannot break the sync. Login refuses ambiguity.
CREATE INDEX contacts_email_idx ON contacts (email) WHERE deleted_at IS NULL;

CREATE TABLE products (
  id              text PRIMARY KEY,
  name            text,
  ss_updated_at   timestamptz,
  synced_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE TABLE orders (
  id                text PRIMARY KEY,
  po_number         text,
  account_id        text,
  order_date        date,
  order_status      text,
  stage             text,
  delivery_status   text,
  subtotal          numeric(12,2),
  shipping_charge   numeric(12,2),
  small_order_fee   numeric(12,2),
  total             numeric(12,2),
  invoiced          boolean,
  invoice_numbers   text[],
  payment_statuses  text[],
  paid_date         date,
  delivered_on      date,
  tracking_numbers  text[],
  gsa_order_number  text,
  ss_updated_at     timestamptz,
  synced_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE INDEX orders_account_date_idx ON orders (account_id, order_date DESC) WHERE deleted_at IS NULL;

CREATE TABLE line_items (
  id                   text PRIMARY KEY,
  order_id             text,
  product_id           text,
  product_description  text[],
  quantity             numeric(12,2),
  unit_price           numeric(12,2),
  line_status          text,
  ss_updated_at        timestamptz,
  synced_at            timestamptz NOT NULL DEFAULT now(),
  deleted_at           timestamptz
);
CREATE INDEX line_items_order_idx ON line_items (order_id) WHERE deleted_at IS NULL;

CREATE TABLE shipments (
  id               text PRIMARY KEY,
  tracking_number  text,
  order_id         text,
  carrier          text,
  ship_date        date,
  carrier_status   text,
  delivery_date    date,
  ss_updated_at    timestamptz,
  synced_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE INDEX shipments_order_idx ON shipments (order_id) WHERE deleted_at IS NULL;

-- ── Sync bookkeeping ───────────────────────────────────────────────────────

CREATE TABLE sync_state (
  table_name  text PRIMARY KEY,
  watermark   timestamptz NOT NULL
);

CREATE TABLE sync_runs (
  id            bigserial PRIMARY KEY,
  mode          text NOT NULL,            -- incremental | full
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  api_calls     integer NOT NULL DEFAULT 0,
  rows_upserted integer NOT NULL DEFAULT 0,
  rows_deleted  integer NOT NULL DEFAULT 0,
  ok            boolean,
  error         text
);
CREATE INDEX sync_runs_started_idx ON sync_runs (started_at DESC);

-- ── Access ─────────────────────────────────────────────────────────────────

-- Who may log in. Being a SmartSuite Contact is necessary but NOT sufficient:
-- some Contacts are veterans, and account-wide visibility must only go to
-- purchasing staff that Northcoast has invited.
CREATE TABLE portal_invites (
  email       citext PRIMARY KEY,
  invited_at  timestamptz NOT NULL DEFAULT now(),
  invited_by  text NOT NULL,
  note        text,
  revoked_at  timestamptz
);

CREATE TABLE login_tokens (
  token_hash  bytea PRIMARY KEY,          -- sha256 of the emailed token
  email       citext NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  request_ip  text
);
CREATE INDEX login_tokens_email_idx ON login_tokens (email, created_at DESC);
CREATE INDEX login_tokens_ip_idx ON login_tokens (request_ip, created_at DESC);

CREATE TABLE sessions (
  id_hash       bytea PRIMARY KEY,        -- sha256 of the cookie value
  email         citext NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);

-- Every successful login and every order viewed, for the audit trail.
CREATE TABLE access_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  email       citext,
  event       text NOT NULL,              -- login | logout | view_list | view_order | denied
  order_id    text,
  ip          text
);
CREATE INDEX access_log_at_idx ON access_log (at DESC);

CREATE TABLE schema_migrations (
  name        text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);
