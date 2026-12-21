-- 0011: Repeatable project updates (imports), superseded parts, inactive modules, purchase detail and Pass/Fail/Blocked test results.
-- First user: the Dust Collection revision `dust-selector-uno-v2`, but nothing here is specific to it.
-- Additive only. Safe to run more than once. Needs migration 0010 first. Existing rows keep working; every new column is optional.
-- Lengths follow the cut list rule: a value is typed in mm or in and stored as typed. Nothing here converts one into the other.

-- An import tags each row it creates or adopts with a stable key and a fingerprint of the values it wrote.
-- On a repeat import a row whose current values still match the fingerprint has not been edited, so it may be updated;
-- a row that no longer matches was edited by you and is left alone.
do $$
declare t text;
begin
  foreach t in array array['bom_parts','module_items','module_measurements','review_items','build_phases','build_steps','print_parts','cut_list_items','gpio_assignments'] loop
    execute format('alter table public.%I add column if not exists import_key text check (import_key is null or length(import_key) between 1 and 120)', t);
    execute format('alter table public.%I add column if not exists import_hash text check (import_hash is null or length(import_hash) <= 40)', t);
    execute format('create unique index if not exists %I on public.%I (project_id, import_key) where import_key is not null', t || '_import_key_idx', t);
  end loop;
end $$;

-- Purchase detail on the master hardware list.
alter table public.bom_parts add column if not exists pack_size numeric(10,2) check (pack_size is null or (pack_size > 0 and pack_size <= 100000));
alter table public.bom_parts add column if not exists measured_fit text check (measured_fit is null or length(measured_fit) <= 1000);
-- Superseded by a newer plan: kept with its price and history, left out of active estimates.
alter table public.bom_parts add column if not exists archived_at timestamptz;
alter table public.bom_parts add column if not exists archive_reason text check (archive_reason is null or length(archive_reason) <= 500);
-- 'in_cart' = selected in a shop cart, purchase not yet confirmed.
alter table public.bom_parts drop constraint if exists bom_parts_status_check;
alter table public.bom_parts add constraint bom_parts_status_check check (status in ('planned','in_cart','ordered','received','installed','tested'));

-- A module that is set aside (not deleted, not counted in progress or estimates).
alter table public.project_modules add column if not exists inactive_at timestamptz;

-- Test checklist rows get a four-way result and the record of who ran them.
-- Existing ticked tests (done_at set) are read as 'pass'; the rest as 'pending'.
alter table public.module_items add column if not exists group_label text check (group_label is null or length(group_label) <= 120);
alter table public.module_items add column if not exists result text not null default 'pending' check (result in ('pending','pass','fail','blocked'));
alter table public.module_items add column if not exists observed text check (observed is null or length(observed) <= 2000);
alter table public.module_items add column if not exists operator text check (operator is null or length(operator) <= 120);
alter table public.module_items add column if not exists tested_on date;
alter table public.module_items add column if not exists firmware_version text check (firmware_version is null or length(firmware_version) <= 80);
alter table public.module_items add column if not exists evidence_url text check (evidence_url is null or evidence_url ~* '^https?://');
update public.module_items set result = 'pass' where kind = 'test' and done_at is not null and result = 'pending';

-- A log of applied updates: which revision, when, and what it did. Append-only (no update policy).
create table if not exists public.import_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  revision text not null check (revision ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object' and pg_column_size(summary) <= 60000),
  created_at timestamptz not null default now()
);
create index if not exists import_runs_project_idx on public.import_runs (project_id, revision, created_at desc);
alter table public.import_runs enable row level security;
drop policy if exists import_runs_select on public.import_runs;
create policy import_runs_select on public.import_runs for select using (owner_id = auth.uid());
drop policy if exists import_runs_delete on public.import_runs;
create policy import_runs_delete on public.import_runs for delete using (owner_id = auth.uid());
drop policy if exists import_runs_insert on public.import_runs;
create policy import_runs_insert on public.import_runs for insert with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
