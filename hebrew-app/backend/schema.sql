-- FridgeWise tables. They live in their own schema, beside the existing public.items / public.shopping_items, which are not touched.
create schema if not exists fridgewise;
create table if not exists fridgewise.users (
  id bigint generated always as identity primary key,
  username text not null check (length(username) between 3 and 40),
  username_key text not null unique,
  pass_hash text not null,
  recovery_hash text not null,
  last_update timestamptz,
  demo boolean not null default false,
  use_log jsonb not null default '{}',
  chat jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create table if not exists fridgewise.sessions (
  token_hash text primary key,
  user_id bigint not null references fridgewise.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on fridgewise.sessions(user_id);
create table if not exists fridgewise.items (
  user_id bigint not null references fridgewise.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 60),
  name text not null check (length(name) between 1 and 80),
  cat text not null,
  qty double precision not null check (qty > 0),
  unit text not null,
  exp date not null,
  loc text not null,
  note text not null default '',
  added bigint not null default 0,
  primary key (user_id, id)
);
create table if not exists fridgewise.shopping_items (
  user_id bigint not null references fridgewise.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 60),
  name text not null check (length(name) between 1 and 80),
  why text not null default '',
  done boolean not null default false,
  added bigint not null default 0,
  primary key (user_id, id)
);
-- counters for login throttling and the daily assistant allowance
create table if not exists fridgewise.counters (
  key text primary key,
  n int not null,
  resets_at timestamptz not null
);
