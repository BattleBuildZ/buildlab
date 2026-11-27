-- 0004: saved 3D model per project, plus the link columns that let model pieces generate and update
-- cut list rows, print parts and draft build steps without duplicates. Additive only: nothing existing is
-- altered except new nullable (or defaulted) columns, and projects without a model keep working unchanged.
-- Safe to run more than once.

-- One model per project. The document is validated by the app; the size check is a backstop.
create table if not exists public.project_models (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  doc jsonb not null default '{"schema":1,"pieces":[]}'::jsonb,
  revision integer not null default 1,          -- bumped on every save; a stale save is refused
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(doc) = 'object' and pg_column_size(doc) <= 2000000)
);
drop trigger if exists project_models_set_updated_at on public.project_models;
create trigger project_models_set_updated_at before update on public.project_models
  for each row execute function public.set_updated_at();

alter table public.project_models enable row level security;
drop policy if exists project_models_select on public.project_models;
create policy project_models_select on public.project_models for select using (owner_id = auth.uid());
drop policy if exists project_models_insert on public.project_models;
create policy project_models_insert on public.project_models for insert with check (
  owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
drop policy if exists project_models_update on public.project_models;
create policy project_models_update on public.project_models for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
drop policy if exists project_models_delete on public.project_models;
create policy project_models_delete on public.project_models for delete using (owner_id = auth.uid());

-- Cut list rows made from the model. model_key is the stable identity of the row; model_piece_ids are the model
-- pieces it counts; model_synced is what the model last wrote, so later syncs never overwrite your own edits.
alter table public.cut_list_items
  add column if not exists model_key text,
  add column if not exists model_piece_ids text[] not null default '{}',
  add column if not exists model_synced jsonb;
create unique index if not exists cut_list_items_model_key_uq on public.cut_list_items (project_id, model_key) where model_key is not null;

-- Print checklist parts made from the model, and the STL files generated for them (model_hash marks a generated file).
alter table public.print_parts
  add column if not exists model_key text,
  add column if not exists model_piece_ids text[] not null default '{}',
  add column if not exists model_synced jsonb,
  add column if not exists model_note text;
create unique index if not exists print_parts_model_key_uq on public.print_parts (project_id, model_key) where model_key is not null;
alter table public.print_files add column if not exists model_hash text;
-- At most one generated STL per part, so a repeated or concurrent export can never leave two.
create unique index if not exists print_files_generated_uq on public.print_files (print_part_id) where model_hash is not null;

-- Draft build steps. draft_key makes "Create Draft Build Steps" safe to repeat: a key is only ever added once.
alter table public.build_phases add column if not exists draft_key text;
alter table public.build_steps add column if not exists draft_key text;
create unique index if not exists build_phases_draft_key_uq on public.build_phases (project_id, draft_key) where draft_key is not null;
create unique index if not exists build_steps_draft_key_uq on public.build_steps (project_id, draft_key) where draft_key is not null;
