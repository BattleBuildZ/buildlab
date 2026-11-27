-- 0005: the separate 3D design tool. Saved designs belong to you (not to a project), reopen on any device, and can be
-- attached to one project so their printed parts can be sent to that project's Print Checklist.
-- Additive only: one new table, and four new nullable columns on print_parts. Nothing existing changes.
-- Safe to run more than once.

create table if not exists public.designs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  project_id uuid references public.projects(id) on delete set null,  -- the project it is attached to, if any
  doc jsonb not null default '{"schema":1,"bodies":[]}'::jsonb,       -- the design; validated by the app
  revision integer not null default 1,                                -- bumped on every save; a stale save is refused
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(doc) = 'object' and pg_column_size(doc) <= 2000000)
);
create index if not exists designs_owner_idx on public.designs (owner_id, updated_at desc);
create index if not exists designs_project_idx on public.designs (project_id) where project_id is not null;
drop trigger if exists designs_set_updated_at on public.designs;
create trigger designs_set_updated_at before update on public.designs
  for each row execute function public.set_updated_at();

alter table public.designs enable row level security;
drop policy if exists designs_select on public.designs;
create policy designs_select on public.designs for select using (owner_id = auth.uid());
drop policy if exists designs_insert on public.designs;
create policy designs_insert on public.designs for insert with check (
  owner_id = auth.uid()
  and (project_id is null or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid())));
drop policy if exists designs_update on public.designs;
create policy designs_update on public.designs for update using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (project_id is null or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid())));
drop policy if exists designs_delete on public.designs;
create policy designs_delete on public.designs for delete using (owner_id = auth.uid());

-- Print Checklist parts that came from a design body. These columns are separate from model_key (used by the project
-- Workbench) so the two tools never touch each other's rows. design_synced is what the design last wrote, so a later
-- send never overwrites a name or quantity you edited by hand. Deleting a design keeps the parts and their files.
alter table public.print_parts
  add column if not exists design_id uuid references public.designs(id) on delete set null,
  add column if not exists design_body_id text,
  add column if not exists design_synced jsonb,
  add column if not exists design_note text;
create unique index if not exists print_parts_design_body_uq on public.print_parts (project_id, design_id, design_body_id) where design_id is not null;
