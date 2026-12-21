-- 0014: Cleanup of obsolete BuildLab tables, columns and functions.   ** DESTRUCTIVE: NOT APPLIED **
--
-- This file is deliberately NOT in supabase/migrations. Nothing runs it automatically. Read it, then run it
-- yourself in the Supabase SQL editor only after approving it. Take a backup first (Supabase dashboard,
-- Database, Backups), because dropped tables cannot be brought back.
--
-- What it removes (all belong to retired features: the Smart Workbench modules, the Workbench 3D model, the
-- Dust Collection "Update specs" tool):
--   tables:    project_modules, module_items, module_measurements, bom_parts, bom_allocations, review_items,
--              firmware_configs, firmware_versions, project_models, import_runs
--   columns:   build_steps.module_id, print_parts.module_id, gpio_assignments.module_id,
--              cut_list_items.model_key / model_piece_ids / model_synced,
--              print_parts.model_key / model_piece_ids / model_synced / model_note,
--              build_phases.draft_key, build_steps.draft_key,
--              import_key and import_hash on build_phases, build_steps, print_parts, cut_list_items, gpio_assignments
--   functions: check_module_links, check_tagged_module, add_firmware_version
--
-- What it keeps (BuildLab uses these): accounts and authentication (auth.*), projects and project settings,
-- build phases (including completion_criteria and build_phase_deps), build steps and everything from migrations
-- 0012 and 0013 (Build, Workshop Mode, the Build Assistant and its settings), hardware_items, cut list, print
-- parts and files (print_files.model_hash stays: 3D Designs uses it), 3D designs, electronics projects, GPIO,
-- the cut optimizer, component inventory, locations, QR codes, test procedures and runs, storage buckets, and
-- the shared helper function set_updated_at(). Nothing in the auth or storage schemas is touched.
--
-- Safe to run twice (every statement uses IF EXISTS / OR REPLACE). All-or-nothing: it runs in one transaction.

begin;

-- 1. Phase dependencies kept their integrity check inside the module function. Give them their own, then drop the old one.
create or replace function public.check_phase_dep_links() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.build_phases b where b.id in (new.phase_id, new.depends_on_phase_id) and b.project_id = new.project_id) <> 2 then
    raise exception 'Both phases must belong to this project.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists build_phase_deps_links on public.build_phase_deps;
create trigger build_phase_deps_links before insert or update on public.build_phase_deps
  for each row execute function public.check_phase_dep_links();

-- 2. Triggers that tagged rows with a module.
drop trigger if exists build_steps_module_tag on public.build_steps;
drop trigger if exists print_parts_module_tag on public.print_parts;
drop trigger if exists gpio_assignments_module_tag on public.gpio_assignments;

-- 3. Obsolete tables (their policies, indexes, triggers and the rows in them go with them).
drop table if exists public.bom_allocations cascade;
drop table if exists public.review_items cascade;
drop table if exists public.module_measurements cascade;
drop table if exists public.module_items cascade;
drop table if exists public.firmware_versions cascade;
drop table if exists public.firmware_configs cascade;
drop table if exists public.bom_parts cascade;
drop table if exists public.project_modules cascade;
drop table if exists public.project_models cascade;
drop table if exists public.import_runs cascade;

-- 4. Obsolete columns on tables that stay (their indexes go with them).
alter table public.build_steps       drop column if exists module_id;
alter table public.print_parts       drop column if exists module_id;
alter table public.gpio_assignments  drop column if exists module_id;

alter table public.cut_list_items drop column if exists model_key, drop column if exists model_piece_ids, drop column if exists model_synced;
alter table public.print_parts    drop column if exists model_key, drop column if exists model_piece_ids, drop column if exists model_synced, drop column if exists model_note;
alter table public.build_phases   drop column if exists draft_key;
alter table public.build_steps    drop column if exists draft_key;

alter table public.build_phases      drop column if exists import_key, drop column if exists import_hash;
alter table public.build_steps       drop column if exists import_key, drop column if exists import_hash;
alter table public.print_parts       drop column if exists import_key, drop column if exists import_hash;
alter table public.cut_list_items    drop column if exists import_key, drop column if exists import_hash;
alter table public.gpio_assignments  drop column if exists import_key, drop column if exists import_hash;

-- 5. Obsolete functions.
drop function if exists public.add_firmware_version(uuid, text, text);
drop function if exists public.check_tagged_module();
drop function if exists public.check_module_links();

-- 6. Build steps may link to the removed parts list or Workbench model (a "resource" block). Those links can no longer
--    open anything, so remove the blocks and the resource records themselves. The steps and all their other content stay.
delete from public.step_blocks where resource_id in (select id from public.resources where ref_table in ('bom_parts', 'project_models'));
delete from public.resources where ref_table in ('bom_parts', 'project_models');

commit;
