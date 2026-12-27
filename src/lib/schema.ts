/**
 * Database schema. Kept as a string (not a .sql file) so serverless bundles always include it.
 * Each entry runs once, in order, and is recorded in schema_migrations.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: `
CREATE TABLE tenants (
  id text PRIMARY KEY,
  label text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('live','eval')),
  key_enc text NOT NULL,              -- AES-256-GCM, never returned by any API
  key_hash text NOT NULL UNIQUE,
  webhook_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_live_tenant ON tenants (kind) WHERE kind = 'live';

CREATE TABLE ndr_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL REFERENCES tenants(id),
  ndr_id text NOT NULL,
  awb text NOT NULL,
  brand text NOT NULL,
  reason_code text NOT NULL,
  courier_remark text,
  attempt_no int,
  attempted_at timestamptz,
  payment_mode text,
  cod_amount int,
  customer_name text,
  phone_masked text,                  -- the raw phone number is never stored
  phone_hash text NOT NULL,
  preferred_language text,
  address jsonb NOT NULL,
  items jsonb NOT NULL DEFAULT '[]',
  tms_status text NOT NULL DEFAULT 'open',
  original jsonb NOT NULL,            -- address and payment mode before we touched them
  reattempt jsonb,                    -- {date, slot} once booked in the TMS
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, ndr_id)
);
CREATE INDEX ndr_cases_awb ON ndr_cases (tenant_id, awb);
CREATE INDEX ndr_cases_attempted ON ndr_cases (tenant_id, attempted_at DESC);

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL UNIQUE REFERENCES ndr_cases(id),
  tenant_id text NOT NULL REFERENCES tenants(id),
  origin text NOT NULL,               -- auto | console | demo | eval
  state text NOT NULL DEFAULT 'CREATED' CHECK (state IN
    ('CREATED','ANALYSING','CONTACT_PENDING','CUSTOMER_REPLIED','RESOLVING','AWAITING_CONFIRMATION','RESOLVED','ESCALATED','FAILED')),
  outcome text,                       -- rescheduled | address_updated | prepaid | rto | opted_out | closed_politely | no_reply | handed_over
  mode text NOT NULL DEFAULT 'bot' CHECK (mode IN ('bot','human')),
  language text NOT NULL DEFAULT 'en',
  memory jsonb NOT NULL DEFAULT '{}',
  reminder_count int NOT NULL DEFAULT 0 CHECK (reminder_count <= 1),
  escalation_reason text,
  assigned_to text,
  contacted_at timestamptz,
  first_reply_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  lock_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_open ON conversations (state, last_message_at);

CREATE TABLE messages (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id),
  sender text NOT NULL CHECK (sender IN ('agent','customer','ops')),
  text text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}',
  client_id text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (conversation_id, client_id)
);
CREATE INDEX messages_conversation ON messages (conversation_id, id);

CREATE TABLE agent_actions (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id),
  tool text NOT NULL,
  input jsonb NOT NULL DEFAULT '{}',  -- PII masked
  output jsonb NOT NULL DEFAULT '{}', -- PII masked
  ok boolean NOT NULL,
  duration_ms int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX agent_actions_conversation ON agent_actions (conversation_id, id);

-- Outbox: the intent to write is stored, with its idempotency key, before the TMS is called.
CREATE TABLE tms_writes (
  id bigserial PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id),
  case_id uuid NOT NULL REFERENCES ndr_cases(id),
  action text NOT NULL,
  payload jsonb NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','rejected','dead')),
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  response jsonb,
  actor text NOT NULL,
  lock_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX tms_writes_pending ON tms_writes (status, created_at);

-- The per-shipment timeline and audit log.
CREATE TABLE events (
  id bigserial PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id),
  case_id uuid REFERENCES ndr_cases(id),
  type text NOT NULL,
  title text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX events_case ON events (case_id, id);
CREATE INDEX events_recent ON events (tenant_id, id DESC);
-- The audit log is append-only: the database itself refuses edits and deletes.
CREATE FUNCTION events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'events is append-only'; END $$;
CREATE TRIGGER events_no_change BEFORE UPDATE OR DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION events_append_only();

CREATE TABLE opt_outs (
  tenant_id text NOT NULL REFERENCES tenants(id),
  phone_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, phone_hash)
);

CREATE TABLE brand_configs (
  brand text PRIMARY KEY,
  tone text NOT NULL DEFAULT 'friendly' CHECK (tone IN ('friendly','formal')),
  allowed_actions jsonb NOT NULL DEFAULT '["reattempt","address","prepaid","rto"]',
  languages jsonb NOT NULL DEFAULT '["en","hinglish","hi","ta"]',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pincodes (
  pincode text PRIMARY KEY,
  serviceable boolean NOT NULL,
  city text,
  checked_at timestamptz NOT NULL DEFAULT now()
);

-- One row per TMS key: the "theoretical arrival time" of a GCRA rate limiter shared by all instances.
CREATE TABLE rate_limits (
  key_hash text PRIMARY KEY,
  tat timestamptz NOT NULL
);

CREATE TABLE llm_calls (
  id bigserial PRIMARY KEY,
  conversation_id uuid REFERENCES conversations(id),
  model text NOT NULL,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  cost_inr numeric NOT NULL DEFAULT 0,
  ok boolean NOT NULL,
  error text,
  duration_ms int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sync_state (
  tenant_id text PRIMARY KEY REFERENCES tenants(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  next_page int NOT NULL DEFAULT 1,
  backlog_done boolean NOT NULL DEFAULT false,
  lock_until timestamptz,
  last_run_at timestamptz,
  last_error text
);
`,
  },
];
