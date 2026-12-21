-- Checks supabase/pending/0014_cleanup_legacy.sql (run after 11b_pre_cleanup.sql and the cleanup, twice in a row).
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
do $$ declare t text; c record; f text; begin
  foreach t in array array['project_modules','module_items','module_measurements','bom_parts','bom_allocations','review_items','firmware_configs','firmware_versions','project_models','import_runs'] loop
    assert to_regclass('public.' || t) is null, 'table removed: ' || t;
  end loop;
  for c in select * from (values ('build_steps','module_id'),('print_parts','module_id'),('gpio_assignments','module_id'),('cut_list_items','model_key'),('cut_list_items','model_piece_ids'),('cut_list_items','model_synced'),('print_parts','model_key'),('print_parts','model_piece_ids'),('print_parts','model_synced'),('print_parts','model_note'),('build_phases','draft_key'),('build_steps','draft_key'),('build_phases','import_key'),('build_steps','import_hash'),('print_parts','import_key'),('cut_list_items','import_hash'),('gpio_assignments','import_key')) v(t, col) loop
    assert not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = c.t and column_name = c.col), 'column removed: ' || c.t || '.' || c.col;
  end loop;
  foreach f in array array['check_module_links','check_tagged_module','add_firmware_version'] loop
    assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f), 'function removed: ' || f;
  end loop;
  -- kept
  foreach t in array array['projects','build_phases','build_phase_deps','build_steps','step_blocks','resources','hardware_items','print_files','print_parts','cut_list_items','designs','gpio_assignments','electronic_components','test_runs','project_v2_settings','project_components'] loop
    assert to_regclass('public.' || t) is not null, 'table kept: ' || t;
  end loop;
  assert exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'print_files' and column_name = 'model_hash'), 'print_files.model_hash kept (3D Designs uses it)';
  assert exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'build_phases' and column_name = 'completion_criteria'), 'completion_criteria kept';
  assert exists (select 1 from pg_proc where proname = 'set_updated_at'), 'shared helper kept';
  assert exists (select 1 from pg_proc where proname = 'v2_complete_step'), 'Build functions kept';
end $$;

-- data: the kept rows are intact, the links to removed things are gone, the rest of the step stays
do $$ begin
  assert (select count(*) from public.build_phase_deps where project_id = '10000000-0000-0000-0000-0000000000f1') = 1, 'phase dependency kept';
  assert (select completion_criteria from public.build_phases where id = '11000000-0000-0000-0000-0000000000f1') = 'Square within 1 mm', 'completion criteria kept';
  assert (select count(*) from public.hardware_items where project_id = '10000000-0000-0000-0000-0000000000f1') = 1, 'hardware list kept';
  assert (select count(*) from public.build_steps where id = '14000000-0000-0000-0000-0000000000f1') = 1, 'the step stays';
  assert (select count(*) from public.step_blocks where step_id = '14000000-0000-0000-0000-0000000000f1') = 2, 'only the link to the removed parts list was removed from the step';
  assert not exists (select 1 from public.resources where ref_table = 'bom_parts'), 'resources for the removed parts list are gone';
  assert exists (select 1 from public.resources where id = '15000000-0000-0000-0000-0000000000f2'), 'other resources kept';
end $$;

-- phase dependencies still refuse phases from another project, and are still owner-only
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
do $$ begin
  begin insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000f1', '11000000-0000-0000-0000-0000000000f1', '11000000-0000-0000-0000-0000000000f3'); assert false, 'a phase from another project must be refused';
  exception when check_violation then null; end;
  begin insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000f1', '11000000-0000-0000-0000-0000000000f1', '11000000-0000-0000-0000-0000000000f1'); assert false, 'a phase cannot wait on itself';
  exception when check_violation then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$ begin assert (select count(*) from public.build_phase_deps) = 0, 'another account sees none of these dependencies'; end $$;
reset role;
