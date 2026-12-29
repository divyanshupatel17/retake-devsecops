create schema app;

create table app.users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique check (email = lower(email) and length(email) <= 254),
  password_hash text not null,
  role          text not null default 'user' check (role in ('user', 'admin')),
  created_at    timestamptz not null default now()
);

-- Tokens are stored as SHA-256, so a leak exposes no live session.
create table app.sessions (
  token_hash bytea primary key,
  user_id    uuid not null references app.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on app.sessions (user_id);

-- reserved: credits held by unfinished jobs.
create table app.wallets (
  user_id  uuid primary key references app.users on delete cascade,
  balance  integer not null default 0 check (balance >= 0),
  reserved integer not null default 0 check (reserved >= 0 and reserved <= balance)
);

-- app_api has no grant on prompt.
create table app.templates (
  slug        text primary key,
  position    integer not null unique,
  title       text not null,
  description text not null,
  category    text not null,
  cost        integer not null check (cost > 0),
  prompt      text not null,
  is_canary   boolean not null default false,
  demo_fault  text check (demo_fault in ('always', 'once'))
);

create table app.uploads (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references app.users on delete cascade,
  mime       text not null check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  bytes      integer not null check (bytes between 1 and 2097152),
  created_at timestamptz not null default now()
);
create index on app.uploads (user_id);

create table app.jobs (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references app.users on delete cascade,
  idempotency_key text not null check (length(idempotency_key) between 8 and 100),
  template_slug   text not null references app.templates,
  product_name    text not null check (length(product_name) between 1 and 80),
  upload_id       uuid references app.uploads,
  cost            integer not null check (cost > 0),
  status          text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  attempts        integer not null default 0,
  max_attempts    integer not null default 3,
  lease_token     uuid,
  lease_until     timestamptz,
  request_id      text not null,
  error           text,
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  unique (user_id, idempotency_key)
);
create index on app.jobs (user_id, created_at desc);
create index on app.jobs (status, created_at) where status in ('queued', 'running');

-- Append only. The unique indexes make a double charge impossible.
create table app.credit_ledger (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references app.users on delete cascade,
  job_id     uuid references app.jobs on delete cascade,
  kind       text not null check (kind in ('grant', 'reserve', 'charge', 'release', 'refund')),
  amount     integer not null check (amount > 0),
  note       text,
  created_at timestamptz not null default now()
);
create index on app.credit_ledger (user_id, id desc);
create unique index one_entry_of_each_kind_per_job on app.credit_ledger (job_id, kind);
create unique index one_outcome_per_job on app.credit_ledger (job_id) where kind in ('charge', 'release');

create table app.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid,
  action     text not null,
  target     text,
  detail     jsonb not null default '{}'
);
