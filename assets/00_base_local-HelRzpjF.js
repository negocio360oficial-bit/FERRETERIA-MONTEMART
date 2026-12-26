var e=`-- Base del SERVIDOR LOCAL de la tienda: lo que en la nube provee Supabase
-- (roles, esquema auth, auth.uid(), storage). Se ejecuta antes de las migraciones
-- y es idempotente (se vuelve a ejecutar en cada arranque).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;
grant anon, authenticated to authenticator;
create extension if not exists pgcrypto;

create schema if not exists auth;
create table if not exists auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text unique,
  encrypted_password  text,
  raw_user_meta_data  jsonb default '{}'::jsonb,
  banned_until        timestamptz,
  email_confirmed_at  timestamptz default now(),
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);
-- Sesiones del servidor local (tokens de renovación guardados como hash).
create table if not exists auth.sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  refresh_hash  text not null unique,
  prev_hash     text,
  rotated_at    timestamptz,
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);
create index if not exists ix_auth_sessions_user on auth.sessions(user_id);
revoke all on auth.users, auth.sessions from anon, authenticated;

create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid, created_at timestamptz default now());
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to authenticated;
grant select on storage.buckets to anon, authenticated;

-- Control interno del servidor local.
create schema if not exists local_srv;
create table if not exists local_srv.migraciones (nombre text primary key, aplicada timestamptz not null default now());
revoke all on schema local_srv from public;
`;export{e as default};