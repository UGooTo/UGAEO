-- UG·AEO Account Service (v4) — PostgreSQL schema
-- 细节见 docs/产品迭代开发方案-v4-终极执行版.md §9.2

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email citext UNIQUE NOT NULL,
  name text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS passkeys (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text UNIQUE NOT NULL,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports jsonb,
  name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_otps (
  id uuid PRIMARY KEY,
  email citext NOT NULL,
  code_hash text NOT NULL,
  purpose text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  ip inet,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_otps_email_created_idx ON email_otps(email, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  refresh_token_hash text NOT NULL,
  user_agent text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_token_idx ON sessions(refresh_token_hash);

CREATE TABLE IF NOT EXISTS apps (
  id text PRIMARY KEY,
  name text NOT NULL,
  redirect_uris text[] NOT NULL DEFAULT '{}',
  scopes text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS grants (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE IF NOT EXISTS installations (
  install_id text NOT NULL,
  app_id text NOT NULL,
  user_id uuid,
  version text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (install_id, app_id)
);

CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  app_id text NOT NULL,
  user_id uuid,
  install_id text NOT NULL,
  name text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}'::jsonb,
  client_ts timestamptz,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_received_idx ON events(received_at);
CREATE INDEX IF NOT EXISTS events_name_received_idx ON events(name, received_at);
CREATE INDEX IF NOT EXISTS events_install_idx ON events(install_id);

CREATE TABLE IF NOT EXISTS daily_metrics (
  day date NOT NULL,
  app_id text NOT NULL,
  registered bigint NOT NULL DEFAULT 0,
  new_users bigint NOT NULL DEFAULT 0,
  dau bigint NOT NULL DEFAULT 0,
  wau bigint NOT NULL DEFAULT 0,
  mau bigint NOT NULL DEFAULT 0,
  publishes bigint NOT NULL DEFAULT 0,
  ai_tokens bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, app_id)
);

CREATE TABLE IF NOT EXISTS usage_ledger (
  id bigserial PRIMARY KEY,
  user_id uuid,
  install_id text,
  app_id text NOT NULL,
  task_type text,
  model text,
  prompt_tokens int,
  completion_tokens int,
  cost numeric(12,4),
  content_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 商业化预留：M7 建表不写业务，M8 才启用
CREATE TABLE IF NOT EXISTS plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  limits jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE IF NOT EXISTS entitlements (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES plans(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  source text
);

-- 多应用共享资产预留：M8 才启用
CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assets (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,
  ref_id text,
  title text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS asset_grants (
  asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  user_id uuid,
  scope text NOT NULL DEFAULT 'read',
  PRIMARY KEY (asset_id, app_id, user_id)
);
