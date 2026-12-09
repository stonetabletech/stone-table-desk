-- Stone Table Desk — cloud sync schema (Supabase / Postgres)
--
-- Run this once in the Supabase dashboard: SQL Editor → New query → paste → Run.
--
-- Design:
--   * One generic `records` table holds every synced entity as JSON (clients, jobs, invoices...).
--     The app is local-first; the server is a durable, multi-device copy. New fields in the app
--     need NO database migration.
--   * `server_seq` is a monotonically increasing change counter → devices pull "everything after
--     my cursor". Last-writer-wins per record, decided by the record's own updatedAt.
--   * Row Level Security: every row belongs to an organisation; users only see their org's rows.
--     Today the org is just you. Adding staff later = adding rows to `org_members`.
--   * Password-vault entries arrive already encrypted (AES-GCM on the phone). The server never
--     sees vault plaintext.
--   * Typed reporting views (bottom) give SQL-friendly tables for accounting/BI tools.

create extension if not exists pgcrypto;

-- ───────────── organisations (multi-user ready) ─────────────
create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.org_members (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'admin', 'technician', 'bookkeeper')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- The org of the signed-in user (first membership). Creates a personal org on first use.
create or replace function public.current_org() returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from org_members where user_id = auth.uid() order by created_at limit 1;
  if o is null and auth.uid() is not null then
    insert into orgs(name) values ('My business') returning id into o;
    insert into org_members(org_id, user_id, role) values (o, auth.uid(), 'owner');
  end if;
  return o;
end $$;

-- ───────────── synced records ─────────────
create sequence if not exists public.records_seq;

create table if not exists public.records (
  org_id uuid not null references public.orgs(id) on delete cascade,
  id text not null,                         -- "<table>/<entity id>"
  kind text not null,                       -- clients | jobs | invoices | ...
  data jsonb not null,
  client_updated_at timestamptz not null,
  deleted boolean not null default false,
  updated_by uuid default auth.uid(),
  server_seq bigint not null default nextval('public.records_seq'),
  primary key (org_id, id)
);

create index if not exists records_org_seq on public.records (org_id, server_seq);
create index if not exists records_org_kind on public.records (org_id, kind);

alter table public.orgs enable row level security;
alter table public.org_members enable row level security;
alter table public.records enable row level security;

drop policy if exists "members read org" on public.orgs;
create policy "members read org" on public.orgs for select
  using (exists (select 1 from org_members m where m.org_id = id and m.user_id = auth.uid()));

drop policy if exists "read own memberships" on public.org_members;
create policy "read own memberships" on public.org_members for select using (user_id = auth.uid());

drop policy if exists "members read records" on public.records;
create policy "members read records" on public.records for select
  using (exists (select 1 from org_members m where m.org_id = records.org_id and m.user_id = auth.uid()));

-- Writes go through push_records() only.

create or replace function public.push_records(rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  n integer := 0;
  o uuid := current_org();
begin
  if o is null then raise exception 'not signed in'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    insert into records (org_id, id, kind, data, client_updated_at, deleted, updated_by)
    values (o, r->>'id', r->>'kind', r->'data', (r->>'updated_at')::timestamptz,
            coalesce((r->>'deleted')::boolean, false), auth.uid())
    on conflict (org_id, id) do update
      set kind = excluded.kind,
          data = excluded.data,
          client_updated_at = excluded.client_updated_at,
          deleted = excluded.deleted,
          updated_by = excluded.updated_by,
          server_seq = nextval('public.records_seq')
      where records.client_updated_at < excluded.client_updated_at;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Explicit permissions (don't rely on project defaults): signed-in users may read (RLS still limits
-- them to their own org) and push; anonymous visitors get nothing.
grant usage on schema public to authenticated;
grant select on public.orgs, public.org_members, public.records to authenticated;
revoke all on public.orgs, public.org_members, public.records from anon;
revoke all on function public.push_records(jsonb) from public, anon;
revoke all on function public.current_org() from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;
grant execute on function public.current_org() to authenticated;

-- ───────────── live updates ─────────────
-- Lets open devices hear about changes instantly (Supabase Realtime). Row Level Security still
-- applies: a device only hears about its own organisation's records.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'records') then
    alter publication supabase_realtime add table public.records;
  end if;
end $$;

-- ───────────── photo storage ─────────────
insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

drop policy if exists "own media read" on storage.objects;
create policy "own media read" on storage.objects for select
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "own media write" on storage.objects;
create policy "own media write" on storage.objects for insert
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "own media update" on storage.objects;
create policy "own media update" on storage.objects for update
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────────── reporting views (read-only, typed) ─────────────
create or replace view public.v_clients with (security_invoker = true) as
select org_id, data->>'id' as id, data->>'code' as code,
       coalesce(data->>'companyName', concat_ws(' ', data->>'firstName', data->>'lastName')) as name,
       data->>'referAs' as refer_as, data->'physicalAddress'->>'suburb' as suburb,
       data->>'status' as status, (data->>'createdAt')::timestamptz as created_at
from public.records where kind = 'clients' and not deleted;

create or replace view public.v_invoices with (security_invoker = true) as
select org_id, data->>'id' as id, data->>'number' as number, data->>'clientId' as client_id,
       data->>'status' as status, (data->>'issueDate')::date as issue_date, (data->>'dueDate')::date as due_date,
       (data->>'subtotal')::bigint / 100.0 as subtotal, (data->>'vat')::bigint / 100.0 as vat,
       (data->>'total')::bigint / 100.0 as total
from public.records where kind = 'invoices' and not deleted;

create or replace view public.v_payments with (security_invoker = true) as
select org_id, data->>'id' as id, data->>'clientId' as client_id, data->>'invoiceId' as invoice_id,
       (data->>'date')::date as date, (data->>'amount')::bigint / 100.0 as amount, data->>'method' as method
from public.records where kind = 'payments' and not deleted;

grant select on public.v_clients, public.v_invoices, public.v_payments to authenticated;
revoke all on public.v_clients, public.v_invoices, public.v_payments from anon;
