-- 0012: BuildLab 2.0 foundation. Stable-ID instruction steps with blocks, checks, dependencies and revisions;
-- a project resource registry (code, boards, files, parts, links) with immutable revisions; build runs and results;
-- import batches with a source map. Additive only: new tables, new nullable / defaulted columns on build_steps, new functions.
-- Safe to run more than once. No existing row is changed and nothing is backfilled. The classic (V1) app never reads any of this.
-- Rollback: supabase/rollbacks/0012_buildlab_v2_down.sql (removes V2 data; build_steps rows and their completion stay).
-- Lengths follow the cut list rule: values are typed in mm or in and stored as typed. Nothing here converts units.

-- ---------------------------------------------------------------- per-project V2 settings
create table if not exists public.project_v2_settings (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  presets text[] not null default '{}' check (presets <@ array['woodworking','printing','electronics','programming','mechanical','fabrication']),
  features text[] not null default '{}' check (features <@ array['design','components','wiring','code','testing']),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- build_steps: stable order key, revision, archive
-- build_phases are the step groups. sort_order stays and is renumbered with sort_key so V1 shows the same order.
alter table public.build_steps add column if not exists sort_key text check (sort_key is null or sort_key ~ '^[0-9A-Za-z]{1,80}$');
alter table public.build_steps add column if not exists archived_at timestamptz;
alter table public.build_steps add column if not exists revision integer not null default 1 check (revision >= 1);
alter table public.build_steps add column if not exists optional boolean not null default false;
alter table public.build_steps add column if not exists est_minutes integer check (est_minutes is null or est_minutes between 0 and 100000);
alter table public.build_steps add column if not exists notes text check (notes is null or length(notes) <= 8000);
create index if not exists build_steps_v2_order_idx on public.build_steps (project_id, phase_id, sort_key);

-- ---------------------------------------------------------------- resource registry
-- One row per thing a step can point at. ref_table / ref_id point at an existing record that stays the owner of its data
-- (hardware, cut pieces, print parts, project files, BOM parts, components). Code, boards and links keep their own text.
create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('component','code','board','file','wiring','model','test','part','tool','link','video','pdf','image')),
  title text not null check (length(btrim(title)) between 1 and 200),
  source text check (source is null or length(source) <= 200),
  ref_table text check (ref_table is null or ref_table in ('hardware_items','cut_list_items','print_parts','project_assets','bom_parts','electronic_components','gpio_assignments','project_models','designs','test_procedures')),
  ref_id uuid,
  url text check (url is null or url ~* '^https?://'),
  path text check (path is null or (length(path) <= 300 and path !~ '(^|/)\.\.(/|$)' and path !~ '^/' and path !~ '\\')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 20000),
  current_revision integer not null default 0 check (current_revision >= 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((ref_table is null) = (ref_id is null))
);
create index if not exists resources_project_idx on public.resources (project_id, kind) where archived_at is null;
create unique index if not exists resources_ref_idx on public.resources (project_id, ref_table, ref_id) where ref_id is not null and archived_at is null;

-- Immutable. A code resource keeps its source text here; a revision never changes after it is written.
create table if not exists public.resource_revisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  revision integer not null check (revision >= 1),
  body text check (body is null or length(body) <= 600000),
  digest text not null check (length(digest) <= 80),
  note text check (note is null or length(note) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (resource_id, revision)
);

-- ---------------------------------------------------------------- step content
create table if not exists public.step_blocks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  step_id uuid not null references public.build_steps(id) on delete cascade,
  sort_key text not null check (sort_key ~ '^[0-9A-Za-z]{1,80}$'),
  type text not null check (type in ('text','action','warning','troubleshooting','resource','media','note')),
  text text not null default '' check (length(text) <= 8000),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 20000),
  resource_id uuid references public.resources(id) on delete restrict,
  captured_revision integer check (captured_revision is null or captured_revision >= 0),
  locator jsonb check (locator is null or (jsonb_typeof(locator) = 'object' and pg_column_size(locator) <= 4000)),
  quantity numeric(12,3) check (quantity is null or quantity >= 0),
  qty_kind text not null default 'reference' check (qty_kind in ('reference','additional')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists step_blocks_step_idx on public.step_blocks (step_id, sort_key);
create index if not exists step_blocks_resource_idx on public.step_blocks (resource_id) where resource_id is not null;

-- A tick box (kind check) or a reading with an optional allowed range (kind reading).
create table if not exists public.step_checks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  step_id uuid not null references public.build_steps(id) on delete cascade,
  sort_key text not null check (sort_key ~ '^[0-9A-Za-z]{1,80}$'),
  kind text not null default 'check' check (kind in ('check','reading')),
  text text not null check (length(btrim(text)) between 1 and 500),
  required boolean not null default true,
  unit text check (unit is null or length(unit) <= 20),
  min_value numeric(14,4),
  max_value numeric(14,4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_value is null or max_value is null or min_value <= max_value)
);
create index if not exists step_checks_step_idx on public.step_checks (step_id, sort_key);

create table if not exists public.step_dependencies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  step_id uuid not null references public.build_steps(id) on delete cascade,
  requires_step_id uuid not null references public.build_steps(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (step_id, requires_step_id),
  check (step_id <> requires_step_id)
);
create index if not exists step_dependencies_req_idx on public.step_dependencies (requires_step_id);

-- Immutable snapshots of a step's content, one per revision.
create table if not exists public.step_revisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  step_id uuid not null references public.build_steps(id) on delete cascade,
  revision integer not null check (revision >= 1),
  snapshot jsonb not null,
  reason text check (reason is null or length(reason) <= 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (step_id, revision)
);

-- ---------------------------------------------------------------- build runs and results
create table if not exists public.build_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null default 'Build' check (length(btrim(title)) between 1 and 120),
  is_primary boolean not null default false,
  status text not null default 'active' check (status in ('active','done','abandoned')),
  started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists build_runs_primary_idx on public.build_runs (project_id) where is_primary;

create table if not exists public.step_results (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  run_id uuid not null references public.build_runs(id) on delete cascade,
  step_id uuid not null references public.build_steps(id) on delete cascade,
  step_revision integer not null default 1,
  status text not null default 'in_progress' check (status in ('in_progress','done','skipped','blocked')),
  checks jsonb not null default '{}'::jsonb check (jsonb_typeof(checks) = 'object'),
  readings jsonb not null default '{}'::jsonb check (jsonb_typeof(readings) = 'object'),
  skip_reason text check (skip_reason is null or length(skip_reason) <= 500),
  blocked_reason text check (blocked_reason is null or length(blocked_reason) <= 1000),
  source text not null default 'v2' check (source in ('v2','v1')),   -- v1: seeded from build_steps.completed_at
  actor uuid default auth.uid(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, step_id)
);
create index if not exists step_results_project_idx on public.step_results (project_id, status);

create table if not exists public.step_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  run_id uuid references public.build_runs(id) on delete set null,
  step_id uuid not null references public.build_steps(id) on delete cascade,
  step_revision integer,
  kind text not null default 'note' check (kind in ('note','issue')),
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists step_notes_step_idx on public.step_notes (step_id, created_at);

-- Where each person left off in a run. Separate from the results so two devices resume the same place.
create table if not exists public.build_cursors (
  run_id uuid not null references public.build_runs(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  step_id uuid references public.build_steps(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (run_id, user_id)
);

-- ---------------------------------------------------------------- imports
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  source_key text not null check (source_key ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  source_kind text not null check (source_kind in ('paste','markdown','json','template')),
  source_text text not null check (length(source_text) <= 1000000),
  source_digest text not null,
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array' and pg_column_size(files) <= 2000000),
  options jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object'),
  status text not null default 'draft' check (status in ('draft','applied','cancelled','undone')),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  undo jsonb check (undo is null or jsonb_typeof(undo) = 'object'),
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
create index if not exists import_batches_project_idx on public.import_batches (project_id, source_key, created_at desc);

-- (project, source, type, external id) -> our id, plus what the source said last time. Unique so a repeat import cannot duplicate.
create table if not exists public.import_map (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  source_key text not null check (source_key ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  item_type text not null check (item_type in ('step','block','check','resource','group')),
  external_id text not null check (length(external_id) between 1 and 200),
  internal_id uuid not null,
  last_snapshot jsonb,
  digest text,
  batch_id uuid references public.import_batches(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (project_id, source_key, item_type, external_id)
);
create index if not exists import_map_internal_idx on public.import_map (internal_id);

-- ---------------------------------------------------------------- integrity: the project must belong to the row's owner; links stay inside one project
create or replace function public.v2_check_project() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.owner_id = coalesce((to_jsonb(new)->>'owner_id')::uuid, (to_jsonb(new)->>'user_id')::uuid)) then
    raise exception 'That project does not belong to you.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.v2_check_refs() returns trigger language plpgsql as $$
declare pj uuid; j jsonb := to_jsonb(new); x uuid;
begin
  -- fields are read through jsonb so one function can serve tables with different columns
  x := nullif(j->>'step_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.build_steps where id = x;
    if pj is distinct from new.project_id then raise exception 'That step belongs to another project.' using errcode = '23514'; end if;
  end if;
  x := nullif(j->>'requires_step_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.build_steps where id = x;
    if pj is distinct from new.project_id then raise exception 'A step cannot depend on a step in another project.' using errcode = '23514'; end if;
  end if;
  x := nullif(j->>'resource_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.resources where id = x;
    if pj is distinct from new.project_id then raise exception 'That resource belongs to another project.' using errcode = '23514'; end if;
  end if;
  x := nullif(j->>'run_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.build_runs where id = x;
    if pj is distinct from new.project_id then raise exception 'That build run belongs to another project.' using errcode = '23514'; end if;
  end if;
  x := nullif(j->>'batch_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.import_batches where id = x;
    if pj is distinct from new.project_id then raise exception 'That import belongs to another project.' using errcode = '23514'; end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['project_v2_settings','resources','resource_revisions','step_blocks','step_checks','step_dependencies','step_revisions','build_runs','step_results','step_notes','build_cursors','import_batches','import_map'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists %I_project on public.%I', t, t);
    execute format('create trigger %I_project before insert or update of project_id on public.%I for each row execute function public.v2_check_project()', t, t);
    if t not in ('project_v2_settings','resources','build_runs','import_batches') then
      execute format('drop trigger if exists %I_refs on public.%I', t, t);
      execute format('create trigger %I_refs before insert or update on public.%I for each row execute function public.v2_check_refs()', t, t);
    end if;
    if t in ('project_v2_settings','resources','step_blocks','step_checks','build_runs','step_results','import_map') then
      execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
      execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    end if;
  end loop;
end $$;

-- Row access: the owner only (the same rule as every V1 table). Immutable tables have no update or delete policy.
do $$
declare t text; own text;
begin
  foreach t in array array['project_v2_settings','resources','resource_revisions','step_blocks','step_checks','step_dependencies','step_revisions','build_runs','step_results','step_notes','build_cursors','import_batches','import_map'] loop
    own := case when t = 'build_cursors' then 'user_id' else 'owner_id' end;
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select using (%I = auth.uid())', t || '_select', t, own);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert with check (%I = auth.uid())', t || '_insert', t, own);
    if t not in ('resource_revisions','step_revisions') then
      execute format('drop policy if exists %I on public.%I', t || '_update', t);
      execute format('create policy %I on public.%I for update using (%I = auth.uid()) with check (%I = auth.uid())', t || '_update', t, own, own);
    end if;
    if t not in ('resource_revisions','step_revisions','step_results','import_batches') then
      execute format('drop policy if exists %I on public.%I', t || '_delete', t);
      execute format('create policy %I on public.%I for delete using (%I = auth.uid())', t || '_delete', t, own);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- functions (security invoker: row policies apply)

-- Display order of a project's steps: groups in their order (ungrouped first), then the step sort key.
create or replace function public.v2_step_order(p_project uuid) returns table (step_id uuid, pos integer)
language sql stable as $$
  select s.id, (row_number() over (order by coalesce(p.sort_order, -1), s.sort_key collate "C", s.sort_order, s.created_at))::integer
  from public.build_steps s left join public.build_phases p on p.id = s.phase_id
  where s.project_id = p_project and s.archived_at is null
$$;

-- Gives steps made in V1 (no sort key yet) a key after every existing key, in their current order. Existing keys are left alone.
create or replace function public.v2_ensure_sort_keys(p_project uuid) returns integer
language plpgsql as $$
declare n integer; mx text;
begin
  select max(sort_key collate "C") into mx from public.build_steps where project_id = p_project and sort_key is not null;
  with ranked as (
    select id, row_number() over (order by sort_order, created_at) as rn from public.build_steps where project_id = p_project and sort_key is null
  )
  update public.build_steps s set sort_key = case when mx is null then 'k' || lpad((r.rn * 10)::text, 7, '0') else mx || lpad(r.rn::text, 4, '0') end
  from ranked r where s.id = r.id;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.v2_renumber(p_project uuid) returns void language plpgsql as $$
begin
  update public.build_steps s set sort_order = o.pos from public.v2_step_order(p_project) o where o.step_id = s.id and s.sort_order is distinct from o.pos;
end $$;

create or replace function public.v2_step_doc(p_step uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', s.title, 'instructions', s.instructions, 'notes', s.notes, 'est_minutes', s.est_minutes, 'optional', s.optional, 'group_id', s.phase_id,
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'type', b.type, 'text', b.text, 'payload', b.payload, 'resource_id', b.resource_id,
        'captured_revision', b.captured_revision, 'locator', b.locator, 'quantity', b.quantity, 'qty_kind', b.qty_kind) order by b.sort_key collate "C", b.created_at)
      from public.step_blocks b where b.step_id = s.id), '[]'::jsonb),
    'checks', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'text', c.text, 'required', c.required, 'unit', c.unit,
        'min_value', c.min_value, 'max_value', c.max_value) order by c.sort_key collate "C", c.created_at)
      from public.step_checks c where c.step_id = s.id), '[]'::jsonb),
    'requires', coalesce((select jsonb_agg(d.requires_step_id order by d.requires_step_id) from public.step_dependencies d where d.step_id = s.id), '[]'::jsonb))
  from public.build_steps s where s.id = p_step
$$;

create or replace function public.v2_would_cycle(p_step uuid, p_req uuid[]) returns boolean language sql stable as $$
  with recursive walk(id) as (
    select unnest(p_req)
    union
    select d.requires_step_id from public.step_dependencies d join walk w on d.step_id = w.id
  ) select exists (select 1 from walk where id = p_step)
$$;

create or replace function public.v2_set_requires(p_step uuid, p_req uuid[]) returns void language plpgsql as $$
declare pj uuid; bad integer;
begin
  select project_id into pj from public.build_steps where id = p_step;
  if pj is null then raise exception 'That step no longer exists.' using errcode = 'P0002'; end if;
  p_req := coalesce((select array_agg(distinct x) from unnest(p_req) x), '{}');
  if p_step = any(p_req) then raise exception 'A step cannot depend on itself.' using errcode = '23514'; end if;
  select count(*) into bad from unnest(p_req) x where not exists (select 1 from public.build_steps where id = x and project_id = pj);
  if bad > 0 then raise exception 'A required step is missing or belongs to another project.' using errcode = '23514'; end if;
  if public.v2_would_cycle(p_step, p_req) then raise exception 'That would make the steps wait on each other in a loop.' using errcode = '23514'; end if;
  delete from public.step_dependencies where step_id = p_step and not (requires_step_id = any(p_req));
  insert into public.step_dependencies (project_id, step_id, requires_step_id)
    select pj, p_step, x from unnest(p_req) x on conflict (step_id, requires_step_id) do nothing;
end $$;

-- Writes a step's content in one transaction. Keys that are absent from p_doc are left alone.
-- Existing block / check ids are updated in place (so links and results keep pointing at them); ids not in the list are removed.
-- Returns the revision after the write. A new revision and snapshot are made only when the content really changed.
create or replace function public.v2_write_step(p_step uuid, p_doc jsonb, p_expected integer default null, p_reason text default null) returns integer
language plpgsql as $$
declare
  s public.build_steps; b jsonb; c jsonb; n integer; keep uuid[]; bid uuid; rid uuid; rrev integer; before_doc jsonb; after_doc jsonb; rc integer;
begin
  select * into s from public.build_steps where id = p_step for update;
  if not found then raise exception 'That step no longer exists.' using errcode = 'P0002'; end if;
  if p_expected is not null and s.revision <> p_expected then
    raise exception 'conflict: this step changed (now revision %)', s.revision using errcode = 'P0001';
  end if;
  before_doc := public.v2_step_doc(p_step);
  insert into public.step_revisions (project_id, step_id, revision, snapshot, reason) values (s.project_id, s.id, s.revision, before_doc, 'before edit')
    on conflict (step_id, revision) do nothing;

  update public.build_steps set
    title = case when p_doc ? 'title' then btrim(p_doc->>'title') else title end,
    instructions = case when p_doc ? 'instructions' then nullif(p_doc->>'instructions', '') else instructions end,
    notes = case when p_doc ? 'notes' then nullif(p_doc->>'notes', '') else notes end,
    est_minutes = case when p_doc ? 'est_minutes' then nullif(p_doc->>'est_minutes', '')::integer else est_minutes end,
    optional = case when p_doc ? 'optional' then coalesce((p_doc->>'optional')::boolean, false) else optional end,
    phase_id = case when p_doc ? 'group_id' then nullif(p_doc->>'group_id', '')::uuid else phase_id end
  where id = p_step;
  if p_doc ? 'group_id' and nullif(p_doc->>'group_id', '') is not null and not exists (select 1 from public.build_phases where id = (p_doc->>'group_id')::uuid and project_id = s.project_id) then
    raise exception 'That group belongs to another project.' using errcode = '23514';
  end if;

  if p_doc ? 'blocks' then
    keep := '{}'; n := 0;
    for b in select * from jsonb_array_elements(p_doc->'blocks') loop
      n := n + 1;
      bid := coalesce(nullif(b->>'id', '')::uuid, gen_random_uuid());
      rid := nullif(b->>'resource_id', '')::uuid;
      rrev := nullif(b->>'captured_revision', '')::integer;
      if rid is not null and rrev is null then select current_revision into rrev from public.resources where id = rid; end if;
      insert into public.step_blocks (id, project_id, step_id, sort_key, type, text, payload, resource_id, captured_revision, locator, quantity, qty_kind)
      values (bid, s.project_id, p_step, 'b' || lpad((n * 10)::text, 6, '0'), b->>'type', coalesce(b->>'text', ''), coalesce(b->'payload', '{}'::jsonb), rid, rrev,
              case when b->'locator' is null or jsonb_typeof(b->'locator') = 'null' then null else b->'locator' end,
              nullif(b->>'quantity', '')::numeric, coalesce(nullif(b->>'qty_kind', ''), 'reference'))
      on conflict (id) do update set sort_key = excluded.sort_key, type = excluded.type, text = excluded.text, payload = excluded.payload, resource_id = excluded.resource_id,
        captured_revision = excluded.captured_revision, locator = excluded.locator, quantity = excluded.quantity, qty_kind = excluded.qty_kind
        where public.step_blocks.step_id = p_step;
      get diagnostics rc = row_count;
      if rc = 0 then raise exception 'A block id already belongs to another step.' using errcode = '23514'; end if;
      keep := keep || bid;
    end loop;
    delete from public.step_blocks where step_id = p_step and not (id = any(keep));
  end if;

  if p_doc ? 'checks' then
    keep := '{}'; n := 0;
    for c in select * from jsonb_array_elements(p_doc->'checks') loop
      n := n + 1;
      bid := coalesce(nullif(c->>'id', '')::uuid, gen_random_uuid());
      insert into public.step_checks (id, project_id, step_id, sort_key, kind, text, required, unit, min_value, max_value)
      values (bid, s.project_id, p_step, 'c' || lpad((n * 10)::text, 6, '0'), coalesce(nullif(c->>'kind', ''), 'check'), c->>'text', coalesce((c->>'required')::boolean, true),
              nullif(c->>'unit', ''), nullif(c->>'min_value', '')::numeric, nullif(c->>'max_value', '')::numeric)
      on conflict (id) do update set sort_key = excluded.sort_key, kind = excluded.kind, text = excluded.text, required = excluded.required, unit = excluded.unit,
        min_value = excluded.min_value, max_value = excluded.max_value where public.step_checks.step_id = p_step;
      get diagnostics rc = row_count;
      if rc = 0 then raise exception 'A check id already belongs to another step.' using errcode = '23514'; end if;
      keep := keep || bid;
    end loop;
    delete from public.step_checks where step_id = p_step and not (id = any(keep));
  end if;

  if p_doc ? 'requires' then
    perform public.v2_set_requires(p_step, array(select jsonb_array_elements_text(p_doc->'requires')::uuid));
  end if;

  after_doc := public.v2_step_doc(p_step);
  if md5(after_doc::text) <> md5(before_doc::text) then
    update public.build_steps set revision = revision + 1 where id = p_step returning revision into n;
    insert into public.step_revisions (project_id, step_id, revision, snapshot, reason) values (s.project_id, p_step, n, after_doc, p_reason);
    return n;
  end if;
  return s.revision;
end $$;

-- Moves a step to a group and position. Only this step's key changes; V1's sort_order is renumbered in the same transaction.
create or replace function public.v2_move_step(p_step uuid, p_group uuid, p_sort_key text) returns void language plpgsql as $$
declare pj uuid;
begin
  select project_id into pj from public.build_steps where id = p_step;
  if pj is null then raise exception 'That step no longer exists.' using errcode = 'P0002'; end if;
  if p_group is not null and not exists (select 1 from public.build_phases where id = p_group and project_id = pj) then
    raise exception 'That group belongs to another project.' using errcode = '23514';
  end if;
  update public.build_steps set phase_id = p_group, sort_key = p_sort_key where id = p_step;
  perform public.v2_renumber(pj);
end $$;

-- A copy with fresh step, block and check ids. Linked resources are shared, not copied. Completion is not copied.
create or replace function public.v2_duplicate_step(p_step uuid, p_sort_key text) returns uuid language plpgsql as $$
declare s public.build_steps; nid uuid := gen_random_uuid(); d jsonb;
begin
  select * into s from public.build_steps where id = p_step;
  if not found then raise exception 'That step no longer exists.' using errcode = 'P0002'; end if;
  insert into public.build_steps (id, project_id, phase_id, title, instructions, notes, est_minutes, optional, sort_key, sort_order)
    values (nid, s.project_id, s.phase_id, left(s.title, 190) || ' (copy)', s.instructions, s.notes, s.est_minutes, s.optional, p_sort_key, s.sort_order);
  d := public.v2_step_doc(p_step);
  d := jsonb_set(d, '{blocks}', coalesce((select jsonb_agg(e - 'id') from jsonb_array_elements(d->'blocks') e), '[]'::jsonb));
  d := jsonb_set(d, '{checks}', coalesce((select jsonb_agg(e - 'id') from jsonb_array_elements(d->'checks') e), '[]'::jsonb));
  d := d - 'title' - 'group_id';
  perform public.v2_write_step(nid, d, null, 'duplicate of ' || p_step::text);
  perform public.v2_renumber(s.project_id);
  return nid;
end $$;

-- The project's primary run, created on first use. Steps already completed in V1 are carried over as done results.
create or replace function public.v2_primary_run(p_project uuid) returns uuid language plpgsql as $$
declare rid uuid;
begin
  select id into rid from public.build_runs where project_id = p_project and is_primary;
  if rid is not null then return rid; end if;
  if not exists (select 1 from public.projects where id = p_project) then raise exception 'That project no longer exists.' using errcode = 'P0002'; end if;
  perform public.v2_ensure_sort_keys(p_project);
  insert into public.build_runs (project_id, title, is_primary) values (p_project, 'Build', true) on conflict do nothing returning id into rid;
  if rid is null then select id into rid from public.build_runs where project_id = p_project and is_primary; return rid; end if;
  insert into public.step_results (project_id, run_id, step_id, step_revision, status, source, completed_at)
    select s.project_id, rid, s.id, s.revision, 'done', 'v1', s.completed_at from public.build_steps s where s.project_id = p_project and s.completed_at is not null
    on conflict (run_id, step_id) do nothing;
  return rid;
end $$;

-- Saves tick boxes and readings as they are entered. Merges into what is stored, so two quick saves cannot lose each other.
create or replace function public.v2_save_progress(p_run uuid, p_step uuid, p_checks jsonb default '{}', p_readings jsonb default '{}') returns void language plpgsql as $$
declare r public.build_runs; s public.build_steps;
begin
  select * into r from public.build_runs where id = p_run;
  select * into s from public.build_steps where id = p_step;
  if r.id is null or s.id is null or r.project_id <> s.project_id then raise exception 'That step is not part of this build.' using errcode = '23514'; end if;
  insert into public.step_results (project_id, run_id, step_id, step_revision, status, checks, readings)
    values (r.project_id, p_run, p_step, s.revision, 'in_progress', coalesce(p_checks, '{}'), coalesce(p_readings, '{}'))
  on conflict (run_id, step_id) do update set
    checks = public.step_results.checks || coalesce(p_checks, '{}'),
    readings = (public.step_results.readings || coalesce(p_readings, '{}')) - (select coalesce(array_agg(k), '{}') from jsonb_each(coalesce(p_readings, '{}')) e(k, v) where jsonb_typeof(v) = 'null'),
    status = case when public.step_results.status in ('skipped','blocked') then 'in_progress' else public.step_results.status end,
    blocked_reason = case when public.step_results.status = 'blocked' then null else public.step_results.blocked_reason end;
end $$;

create or replace function public.v2_move_cursor(p_run uuid, p_step uuid) returns void language plpgsql as $$
declare pj uuid;
begin
  select project_id into pj from public.build_runs where id = p_run;
  if pj is null then raise exception 'That build no longer exists.' using errcode = 'P0002'; end if;
  insert into public.build_cursors (run_id, user_id, project_id, step_id) values (p_run, auth.uid(), pj, p_step)
    on conflict (run_id, user_id) do update set step_id = excluded.step_id, updated_at = now();
end $$;

-- Complete (or skip) a step and move on. The server decides: required checks, readings in range, prerequisites done, linked files present.
-- Returns {next_step_id}. A refusal raises an exception whose message says why; for a blocked prerequisite, detail holds that step's id.
create or replace function public.v2_complete_step(p_run uuid, p_step uuid, p_skip_reason text default null) returns jsonb language plpgsql as $$
declare
  r public.build_runs; s public.build_steps; res public.step_results; c record; d record; blk record; v jsonb; num numeric; nxt uuid; cur integer;
begin
  select * into r from public.build_runs where id = p_run;
  select * into s from public.build_steps where id = p_step;
  if r.id is null or s.id is null or r.project_id <> s.project_id then raise exception 'That step is not part of this build.' using errcode = '23514'; end if;
  if s.archived_at is not null then raise exception 'That step is archived. Restore it first.' using errcode = '23514'; end if;
  select * into res from public.step_results where run_id = p_run and step_id = p_step;

  if p_skip_reason is not null then
    if not s.optional then raise exception 'Only optional steps can be skipped.' using errcode = '23514'; end if;
    if btrim(p_skip_reason) = '' then raise exception 'Say why you are skipping it.' using errcode = '23514'; end if;
  else
    for d in select q.id, q.title from public.step_dependencies dp join public.build_steps q on q.id = dp.requires_step_id
             where dp.step_id = p_step and q.archived_at is null
               and not exists (select 1 from public.step_results x where x.run_id = p_run and x.step_id = q.id and x.status in ('done','skipped')) loop
      raise exception 'Blocked: finish "%" first.', d.title using errcode = 'P0001', detail = d.id::text;
    end loop;
    for c in select * from public.step_checks where step_id = p_step and required order by sort_key collate "C" loop
      if c.kind = 'check' then
        if coalesce(res.checks->>c.id::text, 'false') <> 'true' then raise exception 'Required check not done: %', c.text using errcode = 'P0001'; end if;
      else
        v := res.readings->c.id::text;
        if v is null or jsonb_typeof(v) = 'null' or nullif(v->>'value', '') is null then raise exception 'Enter a reading for: %', c.text using errcode = 'P0001'; end if;
        num := (v->>'value')::numeric;
        if c.min_value is not null and num < c.min_value then raise exception 'Reading is below the allowed range for: % (min % %)', c.text, c.min_value, coalesce(c.unit, '') using errcode = 'P0001'; end if;
        if c.max_value is not null and num > c.max_value then raise exception 'Reading is above the allowed range for: % (max % %)', c.text, c.max_value, coalesce(c.unit, '') using errcode = 'P0001'; end if;
      end if;
    end loop;
    for blk in select b.id, rs.title, rs.kind, rs.archived_at, rs.current_revision from public.step_blocks b join public.resources rs on rs.id = b.resource_id where b.step_id = p_step loop
      if blk.archived_at is not null then raise exception 'A linked resource was archived: %', blk.title using errcode = 'P0001'; end if;
      if blk.kind in ('code','file') and blk.current_revision = 0 then raise exception 'A linked file is missing: %. Add it first.', blk.title using errcode = 'P0001'; end if;
    end loop;
  end if;

  insert into public.step_results (project_id, run_id, step_id, step_revision, status, skip_reason, completed_at)
    values (r.project_id, p_run, p_step, s.revision, case when p_skip_reason is null then 'done' else 'skipped' end, p_skip_reason, now())
  on conflict (run_id, step_id) do update set step_revision = s.revision, status = excluded.status, skip_reason = excluded.skip_reason, completed_at = now(), blocked_reason = null;
  if r.is_primary then
    update public.build_steps set completed_at = case when p_skip_reason is null then now() else completed_at end where id = p_step;
  end if;

  select pos into cur from public.v2_step_order(r.project_id) where step_id = p_step;
  select o.step_id into nxt from public.v2_step_order(r.project_id) o
    where o.pos > coalesce(cur, 0) and not exists (select 1 from public.step_results x where x.run_id = p_run and x.step_id = o.step_id and x.status in ('done','skipped'))
    order by o.pos limit 1;
  if nxt is null then
    select o.step_id into nxt from public.v2_step_order(r.project_id) o
      where not exists (select 1 from public.step_results x where x.run_id = p_run and x.step_id = o.step_id and x.status in ('done','skipped')) order by o.pos limit 1;
  end if;
  perform public.v2_move_cursor(p_run, coalesce(nxt, p_step));
  return jsonb_build_object('next_step_id', nxt);
end $$;

create or replace function public.v2_reopen_step(p_run uuid, p_step uuid) returns void language plpgsql as $$
declare r public.build_runs;
begin
  select * into r from public.build_runs where id = p_run;
  if r.id is null then raise exception 'That build no longer exists.' using errcode = 'P0002'; end if;
  update public.step_results set status = 'in_progress', completed_at = null, skip_reason = null where run_id = p_run and step_id = p_step;
  if r.is_primary then update public.build_steps set completed_at = null where id = p_step; end if;
end $$;

create or replace function public.v2_report_issue(p_run uuid, p_step uuid, p_body text, p_block boolean default false) returns void language plpgsql as $$
declare r public.build_runs; s public.build_steps;
begin
  select * into r from public.build_runs where id = p_run;
  select * into s from public.build_steps where id = p_step;
  if r.id is null or s.id is null or r.project_id <> s.project_id then raise exception 'That step is not part of this build.' using errcode = '23514'; end if;
  insert into public.step_notes (project_id, run_id, step_id, step_revision, kind, body) values (r.project_id, p_run, p_step, s.revision, 'issue', p_body);
  if p_block then
    insert into public.step_results (project_id, run_id, step_id, step_revision, status, blocked_reason) values (r.project_id, p_run, p_step, s.revision, 'blocked', left(p_body, 1000))
    on conflict (run_id, step_id) do update set status = 'blocked', blocked_reason = left(p_body, 1000) where public.step_results.status <> 'done';
  end if;
end $$;

-- New code or text revision for a resource. expected is the revision the editor started from; a mismatch is a conflict.
create or replace function public.v2_add_revision(p_resource uuid, p_body text, p_expected integer, p_note text default null) returns integer language plpgsql as $$
declare r public.resources; n integer; dg text;
begin
  select * into r from public.resources where id = p_resource for update;
  if not found then raise exception 'That file no longer exists.' using errcode = 'P0002'; end if;
  if p_expected is not null and r.current_revision <> p_expected then
    raise exception 'conflict: this file changed (now revision %)', r.current_revision using errcode = 'P0001';
  end if;
  dg := md5(coalesce(p_body, ''));
  if r.current_revision > 0 and exists (select 1 from public.resource_revisions where resource_id = p_resource and revision = r.current_revision and digest = dg) then
    return r.current_revision;
  end if;
  n := r.current_revision + 1;
  insert into public.resource_revisions (project_id, resource_id, revision, body, digest, note) values (r.project_id, p_resource, n, p_body, dg, p_note);
  update public.resources set current_revision = n where id = p_resource;
  return n;
end $$;

-- Applies an approved import plan in one transaction. The plan is built by the app from a fresh read; ids are chosen by the app.
--   plan: { source_key, groups:[{id,name,create}], resources:[{id,create,kind,title,url,path,metadata,body,expected_revision}],
--           steps:[{id,create,sort_key,expected_revision,doc}], requires:[{step,requires:[ids]}], map:[{type,external_id,internal_id,snapshot,digest}],
--           undo:{...}, summary:{...} }
create or replace function public.v2_apply_import(p_batch uuid, p_plan jsonb) returns jsonb language plpgsql as $$
declare
  bt public.import_batches; g jsonb; r jsonb; st jsonb; m jsonb; q jsonb; n integer := 0; gsort integer; rev integer;
begin
  select * into bt from public.import_batches where id = p_batch for update;
  if not found then raise exception 'That import no longer exists.' using errcode = 'P0002'; end if;
  if bt.status <> 'draft' then raise exception 'This import was already %.', bt.status using errcode = 'P0001'; end if;

  for g in select * from jsonb_array_elements(coalesce(p_plan->'groups', '[]')) loop
    if (g->>'create')::boolean then
      select coalesce(max(sort_order), 0) + 1 into gsort from public.build_phases where project_id = bt.project_id;
      insert into public.build_phases (id, project_id, name, sort_order) values ((g->>'id')::uuid, bt.project_id, g->>'name', gsort);
    end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p_plan->'resources', '[]')) loop
    if (r->>'create')::boolean then
      insert into public.resources (id, project_id, kind, title, source, url, path, metadata)
        values ((r->>'id')::uuid, bt.project_id, r->>'kind', r->>'title', 'import:' || bt.source_key, nullif(r->>'url', ''), nullif(r->>'path', ''), coalesce(r->'metadata', '{}'));
    end if;
    if r ? 'body' and r->>'body' is not null then
      rev := public.v2_add_revision((r->>'id')::uuid, r->>'body', nullif(r->>'expected_revision', '')::integer, 'import ' || bt.source_key);
    end if;
  end loop;

  for st in select * from jsonb_array_elements(coalesce(p_plan->'steps', '[]')) loop
    n := n + 1;
    if (st->>'create')::boolean then
      insert into public.build_steps (id, project_id, phase_id, title, sort_key, sort_order)
        values ((st->>'id')::uuid, bt.project_id, nullif(st->'doc'->>'group_id', '')::uuid, st->'doc'->>'title', st->>'sort_key', 1000000 + n);
    end if;
    perform public.v2_write_step((st->>'id')::uuid, (st->'doc') - 'requires', nullif(st->>'expected_revision', '')::integer, 'import ' || bt.source_key);
    if st ? 'sort_key' and not (st->>'create')::boolean and st->>'sort_key' is not null then
      update public.build_steps set sort_key = st->>'sort_key' where id = (st->>'id')::uuid;
    end if;
  end loop;

  for q in select * from jsonb_array_elements(coalesce(p_plan->'requires', '[]')) loop
    perform public.v2_set_requires((q->>'step')::uuid, array(select jsonb_array_elements_text(q->'requires')::uuid));
  end loop;
  perform public.v2_renumber(bt.project_id);

  for m in select * from jsonb_array_elements(coalesce(p_plan->'map', '[]')) loop
    insert into public.import_map (project_id, source_key, item_type, external_id, internal_id, last_snapshot, digest, batch_id)
      values (bt.project_id, bt.source_key, m->>'type', m->>'external_id', (m->>'internal_id')::uuid, m->'snapshot', m->>'digest', p_batch)
    on conflict (project_id, source_key, item_type, external_id) do update set internal_id = excluded.internal_id, last_snapshot = excluded.last_snapshot, digest = excluded.digest, batch_id = excluded.batch_id, updated_at = now();
  end loop;

  update public.import_batches set status = 'applied', applied_at = now(), summary = coalesce(p_plan->'summary', '{}'), undo = coalesce(p_plan->'undo', '{}') where id = p_batch;
  return jsonb_build_object('steps', n);
end $$;

-- Undo an applied import by making new revisions: created steps and resources are archived, edited steps go back to what they were.
create or replace function public.v2_undo_import(p_batch uuid) returns void language plpgsql as $$
declare bt public.import_batches; u jsonb; e jsonb; sid uuid;
begin
  select * into bt from public.import_batches where id = p_batch for update;
  if not found then raise exception 'That import no longer exists.' using errcode = 'P0002'; end if;
  if bt.status <> 'applied' then raise exception 'Only an applied import can be undone.' using errcode = 'P0001'; end if;
  u := coalesce(bt.undo, '{}');
  for e in select * from jsonb_array_elements(coalesce(u->'updated_steps', '[]')) loop
    perform public.v2_write_step((e->>'id')::uuid, (e->'doc') - 'requires', null, 'undo import');
    perform public.v2_set_requires((e->>'id')::uuid, array(select jsonb_array_elements_text(e->'doc'->'requires')::uuid));
  end loop;
  for sid in select (x)::uuid from jsonb_array_elements_text(coalesce(u->'created_steps', '[]')) x loop
    update public.build_steps set archived_at = now() where id = sid;
  end loop;
  for sid in select (x)::uuid from jsonb_array_elements_text(coalesce(u->'created_resources', '[]')) x loop
    update public.resources set archived_at = now() where id = sid;
  end loop;
  delete from public.import_map where batch_id = p_batch and internal_id in (
    select (x)::uuid from jsonb_array_elements_text(coalesce(u->'created_steps', '[]') || coalesce(u->'created_resources', '[]') || coalesce(u->'created_children', '[]')) x);
  update public.import_batches set status = 'undone' where id = p_batch;
end $$;

grant execute on function public.v2_step_order(uuid), public.v2_ensure_sort_keys(uuid), public.v2_renumber(uuid), public.v2_step_doc(uuid), public.v2_would_cycle(uuid, uuid[]),
  public.v2_set_requires(uuid, uuid[]), public.v2_write_step(uuid, jsonb, integer, text), public.v2_move_step(uuid, uuid, text), public.v2_duplicate_step(uuid, text),
  public.v2_primary_run(uuid), public.v2_save_progress(uuid, uuid, jsonb, jsonb), public.v2_move_cursor(uuid, uuid), public.v2_complete_step(uuid, uuid, text),
  public.v2_reopen_step(uuid, uuid), public.v2_report_issue(uuid, uuid, text, boolean), public.v2_add_revision(uuid, text, integer, text),
  public.v2_apply_import(uuid, jsonb), public.v2_undo_import(uuid) to authenticated;
