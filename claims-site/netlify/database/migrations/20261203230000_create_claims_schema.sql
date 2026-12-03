-- ClaimOwed concept: core schema for the client portal.
-- Users live in Netlify Identity; we store their Identity id + email here.

CREATE TABLE claims (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      TEXT NOT NULL,
  owner_email   TEXT,
  owner_name    TEXT,
  title         TEXT NOT NULL,
  insurer       TEXT,
  policy_number TEXT,
  claim_number  TEXT,
  loss_type     TEXT,
  loss_date     DATE,
  state         TEXT,
  address       TEXT,
  description   TEXT,
  first_offer   NUMERIC(12,2),
  stage         SMALLINT NOT NULL DEFAULT 1,
  assigned_to   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX claims_owner_idx ON claims (owner_id, created_at DESC);
CREATE INDEX claims_stage_idx ON claims (stage, updated_at DESC);

CREATE TABLE documents (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id     UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  uploaded_by  TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'other',
  filename     TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes   BIGINT NOT NULL,
  chunk_count  INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'uploading',  -- uploading | ready
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX documents_claim_idx ON documents (claim_id, created_at);

CREATE TABLE reviews (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id      UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  requested_by  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'queued',    -- queued | running | done | failed
  document_ids  UUID[] NOT NULL DEFAULT '{}',
  result        JSONB,
  error         TEXT,
  model         TEXT,
  input_tokens  INTEGER,
  output_tokens INTEGER,
  approved_by   TEXT,
  approved_at   TIMESTAMPTZ,
  adjuster_note TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at    TIMESTAMPTZ,
  completed_at  TIMESTAMPTZ
);
CREATE INDEX reviews_claim_idx ON reviews (claim_id, created_at DESC);

CREATE TABLE messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id     UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  author_id    TEXT NOT NULL,
  author_email TEXT,
  author_role  TEXT NOT NULL,
  body         TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX messages_claim_idx ON messages (claim_id, created_at);

-- Append-only audit trail: who did what to which claim.
CREATE TABLE events (
  id         BIGSERIAL PRIMARY KEY,
  claim_id   UUID REFERENCES claims(id) ON DELETE CASCADE,
  actor_id   TEXT,
  actor_role TEXT,
  action     TEXT NOT NULL,
  detail     JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX events_claim_idx ON events (claim_id, created_at DESC);
