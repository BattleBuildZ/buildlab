-- Rollback for 0012. Removes BuildLab 2.0 data (blocks, checks, dependencies, revisions, runs, results, notes, imports, resources).
-- build_steps rows, titles, descriptions and completion are NOT deleted; only the columns 0012 added are dropped.
-- Take a backup first. Turning BUILDLAB_V2 off already stops V2 from being used without removing anything.
drop function if exists public.v2_undo_import(uuid), public.v2_apply_import(uuid, jsonb), public.v2_add_revision(uuid, text, integer, text),
  public.v2_report_issue(uuid, uuid, text, boolean), public.v2_reopen_step(uuid, uuid), public.v2_complete_step(uuid, uuid, text), public.v2_move_cursor(uuid, uuid),
  public.v2_save_progress(uuid, uuid, jsonb, jsonb), public.v2_primary_run(uuid), public.v2_duplicate_step(uuid, text), public.v2_move_step(uuid, uuid, text),
  public.v2_write_step(uuid, jsonb, integer, text), public.v2_set_requires(uuid, uuid[]), public.v2_would_cycle(uuid, uuid[]), public.v2_step_doc(uuid),
  public.v2_renumber(uuid), public.v2_ensure_sort_keys(uuid), public.v2_step_order(uuid) cascade;
drop table if exists public.import_map, public.import_batches, public.build_cursors, public.step_notes, public.step_results, public.build_runs,
  public.step_revisions, public.step_dependencies, public.step_checks, public.step_blocks, public.resource_revisions, public.resources, public.project_v2_settings cascade;
drop function if exists public.v2_check_refs(), public.v2_check_project() cascade;
drop index if exists public.build_steps_v2_order_idx;
alter table public.build_steps drop column if exists sort_key, drop column if exists archived_at, drop column if exists revision,
  drop column if exists optional, drop column if exists est_minutes, drop column if exists notes;
