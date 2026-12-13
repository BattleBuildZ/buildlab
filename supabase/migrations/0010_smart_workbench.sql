-- 0010: Project modules, master hardware tracker, review flags, firmware versions and build-phase dependencies.
-- Built for the Smart Workbench project, but nothing here is specific to it: any project can have modules.
-- Additive only. Safe to run more than once. Existing tables keep working; the only changes to them are new optional columns.
-- Lengths follow the cut list rule: a value is typed in mm or in inches and stored as typed. Nothing here converts one into the other.
-- Prices are plain numbers in one currency. Currency is not tracked.
-- Note: public.project_components already exists (inventory-linked components), so the master tracker is bom_parts / bom_allocations.

create table if not exists public.project_modules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  purpose text check (purpose is null or length(purpose) <= 1000),
  overview text check (overview is null or length(overview) <= 8000),
  status text not null default 'not_started' check (status in ('not_started','in_progress','blocked','done')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, key)
);
create index if not exists project_modules_project_idx on public.project_modules (project_id, sort_order);

-- Tests, troubleshooting, notes, revisions and reference links, one table, told apart by kind.
--   test: title = what to check, done_at = checked off, detail = result note
--   troubleshooting: title = symptom, detail = likely cause, extra = what to check or do
--   note / revision: title = heading or version, detail = text
--   reference: title = name, url = link, detail = what it is for
create table if not exists public.module_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  module_id uuid not null references public.project_modules(id) on delete cascade,
  kind text not null check (kind in ('test','troubleshooting','note','revision','reference')),
  title text not null check (length(btrim(title)) between 1 and 300),
  detail text check (detail is null or length(detail) <= 6000),
  extra text check (extra is null or length(extra) <= 6000),
  url text check (url is null or url ~* '^https?://'),
  done_at timestamptz,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists module_items_module_idx on public.module_items (module_id, kind, sort_order);

create table if not exists public.module_measurements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  module_id uuid not null references public.project_modules(id) on delete cascade,
  kind text not null default 'measure' check (kind in ('measure','calibration','setting','assumption')),
  label text not null check (length(btrim(label)) between 1 and 200),
  value_mm numeric(12,3) check (value_mm is null or abs(value_mm) <= 1000000),
  value_in numeric(12,4) check (value_in is null or abs(value_in) <= 40000),
  value_text text check (value_text is null or length(value_text) <= 80),   -- for values that are not lengths: 250, 1.50, 5%
  unit text check (unit is null or length(unit) <= 20),                      -- ms, A, V, %, kg
  status text not null default 'to_measure' check (status in ('to_measure','assumed','nominal','recorded','verified')),
  note text check (note is null or length(note) <= 1000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists module_measurements_module_idx on public.module_measurements (module_id, kind, sort_order);

-- The master hardware list. One row per component for the whole project.
-- sharing = per_module: needed once for each module that lists it (quantities add up).
-- sharing = shared: one physical part used by several modules (counted once: the largest single allocation).
create table if not exists public.bom_parts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  image_url text check (image_url is null or image_url ~* '^https?://'),
  manufacturer text check (manufacturer is null or length(manufacturer) <= 120),
  model text check (model is null or length(model) <= 160),
  product_url text check (product_url is null or product_url ~* '^https?://'),
  datasheet_url text check (datasheet_url is null or datasheet_url ~* '^https?://'),
  sharing text not null default 'per_module' check (sharing in ('per_module','shared')),
  qty_owned numeric(10,2) not null default 0 check (qty_owned >= 0),
  unit_price numeric(12,4) check (unit_price is null or unit_price >= 0),
  supply_volts numeric(8,3) check (supply_volts is null or (supply_volts >= 0 and supply_volts <= 1000)),
  logic_volts numeric(8,3) check (logic_volts is null or (logic_volts >= 0 and logic_volts <= 60)),
  current_a numeric(10,3) check (current_a is null or current_a >= 0),          -- typical or running current
  peak_current_a numeric(10,3) check (peak_current_a is null or peak_current_a >= 0),   -- stall or inrush
  spec_status text not null default 'provisional' check (spec_status in ('verified','provisional')),
  spec_source text check (spec_source is null or length(spec_source) <= 300),
  compat_status text not null default 'unchecked' check (compat_status in ('unchecked','compatible','needs_adapter','incompatible','conflict')),
  compat_note text check (compat_note is null or length(compat_note) <= 1000),
  status text not null default 'planned' check (status in ('planned','ordered','received','installed','tested')),
  hold_purchase boolean not null default false,       -- "do not order yet"
  notes text check (notes is null or length(notes) <= 2000),
  inventory_component_id uuid references public.electronic_components(id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bom_parts_project_idx on public.bom_parts (project_id, sort_order);

create table if not exists public.bom_allocations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  part_id uuid not null references public.bom_parts(id) on delete cascade,
  module_id uuid not null references public.project_modules(id) on delete cascade,
  qty numeric(10,2) not null default 1 check (qty > 0 and qty <= 100000),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (part_id, module_id)
);
create index if not exists bom_allocations_module_idx on public.bom_allocations (module_id);

-- Things the imported information did not settle: missing values, conflicts, assumptions and "do not order yet" notes.
create table if not exists public.review_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  module_id uuid references public.project_modules(id) on delete set null,
  part_id uuid references public.bom_parts(id) on delete set null,
  kind text not null default 'missing' check (kind in ('missing','conflict','assumption','verify','hold')),
  subject text not null check (length(btrim(subject)) between 1 and 200),
  detail text check (detail is null or length(detail) <= 2000),
  source text check (source is null or length(source) <= 200),     -- where it came from, e.g. "One-Dial Workbench v2, p. 8"
  resolved_at timestamptz,
  resolution text check (resolution is null or length(resolution) <= 2000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists review_items_project_idx on public.review_items (project_id, resolved_at, sort_order);

-- Firmware: a config is a named file; every save is a new numbered version and old versions are kept.
create table if not exists public.firmware_configs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  module_id uuid references public.project_modules(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null default 'module' check (kind in ('component_test','module','combined')),
  filename text not null check (filename ~ '^[A-Za-z0-9._-]{1,80}$'),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, filename)
);

create table if not exists public.firmware_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  config_id uuid not null references public.firmware_configs(id) on delete cascade,
  version integer not null check (version >= 1),
  content text not null check (length(content) between 1 and 200000),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (config_id, version)
);

-- A phase can wait on other phases and can state when it counts as finished.
create table if not exists public.build_phase_deps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  phase_id uuid not null references public.build_phases(id) on delete cascade,
  depends_on_phase_id uuid not null references public.build_phases(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (phase_id, depends_on_phase_id),
  check (phase_id <> depends_on_phase_id)
);

alter table public.build_phases add column if not exists completion_criteria text check (completion_criteria is null or length(completion_criteria) <= 4000);
alter table public.build_steps add column if not exists module_id uuid references public.project_modules(id) on delete set null;
alter table public.print_parts add column if not exists module_id uuid references public.project_modules(id) on delete set null;
alter table public.gpio_assignments add column if not exists module_id uuid references public.project_modules(id) on delete set null;
create index if not exists build_steps_module_idx on public.build_steps (module_id) where module_id is not null;
create index if not exists print_parts_module_idx on public.print_parts (module_id) where module_id is not null;
create index if not exists gpio_assignments_module_idx on public.gpio_assignments (module_id) where module_id is not null;

do $$
declare t text;
begin
  foreach t in array array['project_modules','module_items','module_measurements','bom_parts','bom_allocations','review_items','firmware_configs','firmware_versions','build_phase_deps'] loop
    if t not in ('firmware_versions','build_phase_deps') then
      execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
      execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select using (owner_id = auth.uid())', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('create policy %I_delete on public.%I for delete using (owner_id = auth.uid())', t, t);
    execute format('drop policy if exists %I_insert on public.%I', t, t);
    execute format('create policy %I_insert on public.%I for insert with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))', t, t);
    if t not in ('firmware_versions','build_phase_deps') then
      execute format('drop policy if exists %I_update on public.%I', t, t);
      execute format('create policy %I_update on public.%I for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()))', t, t);
    end if;
  end loop;
end $$;

-- Rows that point at a module, part, config or phase must point at one in the same project (and the same owner).
create or replace function public.check_module_links() returns trigger language plpgsql as $$
begin
  if tg_table_name in ('module_items','module_measurements','bom_allocations') then
    if not exists (select 1 from public.project_modules m where m.id = new.module_id and m.project_id = new.project_id) then
      raise exception 'The module is not part of this project.' using errcode = '23514';
    end if;
  end if;
  if tg_table_name = 'bom_allocations' then
    if not exists (select 1 from public.bom_parts b where b.id = new.part_id and b.project_id = new.project_id) then
      raise exception 'The part is not part of this project.' using errcode = '23514';
    end if;
  end if;
  if tg_table_name = 'firmware_versions' then
    if not exists (select 1 from public.firmware_configs c where c.id = new.config_id and c.project_id = new.project_id) then
      raise exception 'The firmware file is not part of this project.' using errcode = '23514';
    end if;
  end if;
  if tg_table_name = 'build_phase_deps' then
    if (select count(*) from public.build_phases b where b.id in (new.phase_id, new.depends_on_phase_id) and b.project_id = new.project_id) <> 2 then
      raise exception 'Both phases must belong to this project.' using errcode = '23514';
    end if;
  end if;
  if tg_table_name in ('review_items','firmware_configs') then
    if new.module_id is not null and not exists (select 1 from public.project_modules m where m.id = new.module_id and m.project_id = new.project_id) then
      raise exception 'The module is not part of this project.' using errcode = '23514';
    end if;
  end if;
  if tg_table_name = 'review_items' then
    if new.part_id is not null and not exists (select 1 from public.bom_parts b where b.id = new.part_id and b.project_id = new.project_id) then
      raise exception 'The part is not part of this project.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['module_items','module_measurements','bom_allocations','review_items','firmware_configs','firmware_versions','build_phase_deps'] loop
    execute format('drop trigger if exists %I_links on public.%I', t, t);
    execute format('create trigger %I_links before insert or update on public.%I for each row execute function public.check_module_links()', t, t);
  end loop;
end $$;

-- A step, print part or pin connection can only be tagged with a module of its own project.
create or replace function public.check_tagged_module() returns trigger language plpgsql as $$
begin
  if new.module_id is not null and not exists (select 1 from public.project_modules m where m.id = new.module_id and m.project_id = new.project_id) then
    raise exception 'The module is not part of this project.' using errcode = '23514';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['build_steps','print_parts','gpio_assignments'] loop
    execute format('drop trigger if exists %I_module_tag on public.%I', t, t);
    execute format('create trigger %I_module_tag before insert or update of module_id on public.%I for each row execute function public.check_tagged_module()', t, t);
  end loop;
end $$;

-- Firmware version numbers count up from 1 per file; the next one is taken in a single statement so two saves cannot collide.
create or replace function public.add_firmware_version(p_config uuid, p_content text, p_note text default null) returns integer
language plpgsql as $$
declare n integer; pid uuid;
begin
  select project_id into pid from public.firmware_configs where id = p_config;
  if pid is null then raise exception 'That firmware file no longer exists.' using errcode = '23503'; end if;
  perform 1 from public.firmware_configs where id = p_config for update;
  select coalesce(max(version), 0) + 1 into n from public.firmware_versions where config_id = p_config;
  insert into public.firmware_versions (project_id, config_id, version, content, note) values (pid, p_config, n, p_content, nullif(btrim(p_note), ''));
  update public.firmware_configs set updated_at = now() where id = p_config;
  return n;
end $$;
