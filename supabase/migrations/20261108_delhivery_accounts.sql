-- Delhivery B2B accounts connected to the Delhivery hub.
-- password_enc and token_enc are AES-GCM encrypted by the server (DELHIVERY_ENC_KEY,
-- falling back to JWT_SECRET); the browser never receives either.
-- Idempotent: safe to re-run.

create table if not exists public.delhivery_accounts (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  env              text not null default 'test' check (env in ('test', 'live')),
  username         text not null,
  password_enc     text not null,
  token_enc        text,
  token_expires_at timestamptz,
  last_login_at    timestamptz,
  last_checked_at  timestamptz,
  last_error       text,
  notes            text default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz,
  unique (env, username)
);

alter table public.delhivery_accounts enable row level security;

notify pgrst, 'reload schema';
