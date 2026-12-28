-- 0022: project memory.
-- A short, structured list of what a project has settled: decisions, named measurements, and requirements or notes.
-- You can add and edit items yourself, and the Assistant can PROPOSE items that you accept (nothing is saved without your approval).
-- Measurements are stored once, in millimetres, and shown in millimetres and inches everywhere.
--
-- ADDITIVE and safe to run more than once. It creates one new table and widens one check on ai_proposals (so a "memory" proposal can be stored).
-- No existing row is changed, moved or deleted. "Removing" an item only puts it away (archived_at), so nothing is ever lost.
-- Until this is run, everything works as before; the Assistant simply cannot propose memory and the Memory section says it is not set up.

create table if not exists public.project_memory (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('decision','measurement','note')),
  title text not null check (length(btrim(title)) between 1 and 200),
  detail text check (detail is null or length(detail) <= 2000),
  value_mm numeric(12,3) check (value_mm is null or (value_mm > 0 and value_mm <= 100000)),
  source text not null default 'manual' check (source in ('manual','assistant')),
  proposal_id uuid references public.ai_proposals(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  -- A measurement has a size; a decision or note does not.
  check ((kind = 'measurement') = (value_mm is not null))
);
create index if not exists project_memory_project_idx on public.project_memory (project_id, created_at) where archived_at is null;

-- The project must be yours, and a proposal it came from must be for the same project.
create or replace function public.project_memory_check() returns trigger language plpgsql set search_path = public as $$
declare pj uuid;
begin
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.owner_id = new.owner_id) then
    raise exception 'That project does not belong to you.' using errcode = '42501';
  end if;
  if new.proposal_id is not null then
    select project_id into pj from public.ai_proposals where id = new.proposal_id;
    if pj is distinct from new.project_id then raise exception 'That proposal belongs to another project.' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists project_memory_refs on public.project_memory;
create trigger project_memory_refs before insert or update on public.project_memory for each row execute function public.project_memory_check();
drop trigger if exists project_memory_set_updated_at on public.project_memory;
create trigger project_memory_set_updated_at before update on public.project_memory for each row execute function public.set_updated_at();

alter table public.project_memory enable row level security;
drop policy if exists project_memory_select on public.project_memory;
create policy project_memory_select on public.project_memory for select using (owner_id = auth.uid());
drop policy if exists project_memory_insert on public.project_memory;
create policy project_memory_insert on public.project_memory for insert with check (owner_id = auth.uid());
drop policy if exists project_memory_update on public.project_memory;
create policy project_memory_update on public.project_memory for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- No delete policy on purpose: items are put away (archived_at), never deleted from the app. They go only with their project.

-- Let the Assistant's proposals be a set of memory items too. The old check was created without a name, so it is found by what it says.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.ai_proposals'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%new_steps%' and pg_get_constraintdef(oid) like '%kind%'
  loop execute format('alter table public.ai_proposals drop constraint %I', c); end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.ai_proposals'::regclass and conname = 'ai_proposals_kind_check') then
    alter table public.ai_proposals add constraint ai_proposals_kind_check check (kind in ('step_content','new_steps','preview','code_change','memory_items'));
  end if;
end $$;
