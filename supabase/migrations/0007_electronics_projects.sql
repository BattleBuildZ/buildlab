-- 0007: Electronics projects. A project can be marked as an electronics project (platform, firmware, difficulty, status),
-- and carries its own experiments (a checklist of steps with an expected and an actual result) and completion criteria.
-- Additive only: three new tables. Nothing existing changes. Safe to run more than once.
-- Experiments are separate from test_runs on purpose: a test run is always about one inventory component, while an
-- experiment is a project-level exercise (for example "Test the linear actuator").

create table if not exists public.electronics_projects (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null check (code ~ '^ELEC-[0-9]{3,}$'),
  platform text not null default 'esp32' check (platform in ('esp32','esp8266','arduino','raspberry_pi','pi_pico','esphome','other')),
  firmware text not null default 'esphome' check (firmware in ('esphome','arduino','c_cpp','micropython','python','other')),
  difficulty text not null default 'beginner' check (difficulty in ('beginner','beginner_intermediate','intermediate','advanced')),
  category text,
  dev_status text not null default 'planning' check (dev_status in ('planning','prototyping','testing','assembling','deployed','maintenance','retired')),
  microcontroller text,
  power_requirements text,
  objective text,
  enabled_tabs text[] not null default '{components,experiments,criteria}',
  template text,                                   -- which built-in template made it, if any
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);

create table if not exists public.project_experiments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  number integer not null check (number >= 1),
  name text not null check (length(btrim(name)) between 1 and 160),
  objective text,
  steps jsonb not null default '[]'::jsonb,        -- [{ "text": "...", "done": false }]
  expected_result text,
  actual_result text,
  notes text,
  status text not null default 'not_started' check (status in ('not_started','ready','in_progress','passed','failed','needs_adjustment','retest_required')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, number),
  check (jsonb_typeof(steps) = 'array' and pg_column_size(steps) <= 100000)
);
create index if not exists project_experiments_project_idx on public.project_experiments (project_id, number);

create table if not exists public.project_criteria (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  text text not null check (length(btrim(text)) between 1 and 500),
  met boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists project_criteria_project_idx on public.project_criteria (project_id, sort_order);

do $$
declare t text;
begin
  foreach t in array array['electronics_projects','project_experiments','project_criteria'] loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select using (owner_id = auth.uid())', t, t);
    execute format('drop policy if exists %I_insert on public.%I', t, t);
    execute format('create policy %I_insert on public.%I for insert with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))', t, t);
    execute format('drop policy if exists %I_update on public.%I', t, t);
    execute format('create policy %I_update on public.%I for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('create policy %I_delete on public.%I for delete using (owner_id = auth.uid())', t, t);
  end loop;
end $$;
