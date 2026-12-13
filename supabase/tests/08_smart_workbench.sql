-- Behavioural tests for migration 0010 (modules, master hardware tracker, review items, firmware versions, phase dependencies).
-- Run after 0001-0010. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'p@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'q@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000c3');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000c1', 'Smart Workbench'), ('10000000-0000-0000-0000-0000000000c3', 'Other project');
insert into public.project_modules (id, project_id, key, name) values
  ('c1000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', 'vacuum', 'Vacuum Controller'),
  ('c1000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000c1', 'dust', 'Dust Collection'),
  ('c1000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-0000000000c3', 'other', 'Other module');
do $$ begin
  begin insert into public.project_modules (project_id, key, name) values ('10000000-0000-0000-0000-0000000000c1', 'vacuum', 'Again'); assert false, 'module key unique per project'; exception when unique_violation then null; end;
  begin insert into public.project_modules (project_id, key, name) values ('10000000-0000-0000-0000-0000000000c1', 'Bad Key', 'x'); assert false, 'key must be a slug'; exception when check_violation then null; end;
  begin insert into public.project_modules (project_id, key, name, status) values ('10000000-0000-0000-0000-0000000000c1', 'k2', 'x', 'finished'); assert false, 'unknown status refused'; exception when check_violation then null; end;
  begin insert into public.project_modules (project_id, key, name) values ('10000000-0000-0000-0000-0000000000c1', 'k3', '   '); assert false, 'blank name refused'; exception when check_violation then null; end;
end $$;

-- items
insert into public.module_items (project_id, module_id, kind, title) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'test', 'Servo releases after every press');
do $$ begin
  begin insert into public.module_items (project_id, module_id, kind, title) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'gossip', 'x'); assert false, 'unknown kind refused'; exception when check_violation then null; end;
  begin insert into public.module_items (project_id, module_id, kind, title, url) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'reference', 'x', 'javascript:alert(1)'); assert false, 'non-http link refused'; exception when check_violation then null; end;
  -- a module of another project cannot be used
  begin insert into public.module_items (project_id, module_id, kind, title) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000003', 'note', 'x'); assert false, 'module of another project refused'; exception when check_violation then null; end;
end $$;

-- measurements: mm and in are stored as typed and never converted
insert into public.module_measurements (project_id, module_id, label, value_in, status) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'Rest gap', 0.04, 'assumed');
insert into public.module_measurements (project_id, module_id, label, value_mm, status) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'Hose ID', 32.5, 'nominal');
do $$ begin
  assert (select value_mm is null and value_in = 0.04 from public.module_measurements where label = 'Rest gap'), 'inch value stored as typed';
  assert (select value_in is null and value_mm = 32.5 from public.module_measurements where label = 'Hose ID'), 'mm value stored as typed';
  begin insert into public.module_measurements (project_id, module_id, label, status) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'x', 'guessed'); assert false, 'unknown status refused'; exception when check_violation then null; end;
end $$;

-- master hardware: one part, shared between two modules
insert into public.bom_parts (id, project_id, name, sharing, unit_price) values ('b2000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', 'ESP32-S3-DevKitC-1', 'shared', 12.5);
insert into public.bom_allocations (project_id, part_id, module_id, qty) values
  ('10000000-0000-0000-0000-0000000000c1', 'b2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 1),
  ('10000000-0000-0000-0000-0000000000c1', 'b2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 1);
do $$ begin
  assert (select spec_status from public.bom_parts) = 'provisional', 'specs are provisional until verified';
  assert (select count(*) from public.bom_allocations) = 2, 'one part, two modules';
  begin insert into public.bom_allocations (project_id, part_id, module_id, qty) values ('10000000-0000-0000-0000-0000000000c1', 'b2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 1); assert false, 'one allocation per part and module'; exception when unique_violation then null; end;
  begin insert into public.bom_allocations (project_id, part_id, module_id, qty) values ('10000000-0000-0000-0000-0000000000c1', 'b2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003', 1); assert false, 'module of another project refused'; exception when check_violation then null; end;
  begin insert into public.bom_allocations (project_id, part_id, module_id, qty) values ('10000000-0000-0000-0000-0000000000c3', 'b2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003', 1); assert false, 'part of another project refused'; exception when check_violation then null; end;
  begin update public.bom_allocations set qty = 0; assert false, 'zero quantity refused'; exception when check_violation then null; end;
  begin insert into public.bom_parts (project_id, name, unit_price) values ('10000000-0000-0000-0000-0000000000c1', 'x', -1); assert false, 'negative price refused'; exception when check_violation then null; end;
  begin insert into public.bom_parts (project_id, name, product_url) values ('10000000-0000-0000-0000-0000000000c1', 'x', 'ftp://x'); assert false, 'non-http link refused'; exception when check_violation then null; end;
  begin insert into public.bom_parts (project_id, name, status) values ('10000000-0000-0000-0000-0000000000c1', 'x', 'shipped'); assert false, 'unknown status refused'; exception when check_violation then null; end;
  begin insert into public.bom_parts (project_id, name, logic_volts) values ('10000000-0000-0000-0000-0000000000c1', 'x', 120); assert false, 'logic voltage over 60 refused'; exception when check_violation then null; end;
end $$;

-- review items
insert into public.review_items (project_id, module_id, kind, subject, source) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000002', 'conflict', 'Actuator force and speed disagree', 'PDF p. 8');
do $$ begin
  begin insert into public.review_items (project_id, kind, subject) values ('10000000-0000-0000-0000-0000000000c1', 'rumor', 'x'); assert false, 'unknown kind refused'; exception when check_violation then null; end;
  begin insert into public.review_items (project_id, module_id, subject) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000003', 'x'); assert false, 'module of another project refused'; exception when check_violation then null; end;
end $$;

-- firmware versions count up per file
insert into public.firmware_configs (id, project_id, module_id, name, kind, filename) values ('f2000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000001', 'Servo bench test', 'component_test', 'Servo-Bench-Test.yaml');
do $$ declare a int; b int; begin
  a := public.add_firmware_version('f2000000-0000-0000-0000-000000000001', 'esphome: {}', 'first');
  b := public.add_firmware_version('f2000000-0000-0000-0000-000000000001', 'esphome: {name: x}', null);
  assert a = 1 and b = 2, 'versions count 1, 2';
  assert (select count(*) from public.firmware_versions) = 2, 'old versions are kept';
  begin insert into public.firmware_configs (project_id, name, filename) values ('10000000-0000-0000-0000-0000000000c1', 'dup', 'Servo-Bench-Test.yaml'); assert false, 'filename unique per project'; exception when unique_violation then null; end;
  begin insert into public.firmware_configs (project_id, name, filename) values ('10000000-0000-0000-0000-0000000000c1', 'bad', '../etc/passwd'); assert false, 'filename must be plain'; exception when check_violation then null; end;
  begin perform public.add_firmware_version('f2000000-0000-0000-0000-0000000000ff', 'x'); assert false, 'unknown file refused'; exception when foreign_key_violation then null; end;
  update public.firmware_versions set content = 'tampered';
  assert (select count(*) from public.firmware_versions where content = 'tampered') = 0, 'saved versions cannot be edited';
end $$;

-- phases, steps and dependencies
insert into public.build_phases (id, project_id, name, completion_criteria) values
  ('d2000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', 'Main controller setup', 'Boots and reports over USB'),
  ('d2000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000c1', 'Vacuum servo prototype', null),
  ('d2000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-0000000000c3', 'Elsewhere', null);
insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000c1', 'd2000000-0000-0000-0000-000000000002', 'd2000000-0000-0000-0000-000000000001');
insert into public.build_steps (project_id, phase_id, module_id, title) values ('10000000-0000-0000-0000-0000000000c1', 'd2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'Test the servo alone');
do $$ begin
  begin insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000c1', 'd2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001'); assert false, 'a phase cannot wait on itself'; exception when check_violation then null; end;
  begin insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000c1', 'd2000000-0000-0000-0000-000000000002', 'd2000000-0000-0000-0000-000000000001'); assert false, 'duplicate dependency refused'; exception when unique_violation then null; end;
  begin insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000c1', 'd2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000003'); assert false, 'phase of another project refused'; exception when check_violation then null; end;
  begin insert into public.build_steps (project_id, module_id, title) values ('10000000-0000-0000-0000-0000000000c1', 'c1000000-0000-0000-0000-000000000003', 'x'); assert false, 'step tagged with a module of another project refused'; exception when check_violation then null; end;
  begin update public.print_parts set module_id = 'c1000000-0000-0000-0000-000000000003'; exception when others then null; end;
end $$;

-- deleting a module keeps its steps and parts (untagged); deleting the project removes everything
delete from public.project_modules where id = 'c1000000-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) from public.build_steps where title = 'Test the servo alone' and module_id is null) = 1, 'step survives its module';
  assert (select count(*) from public.module_items) = 0, 'module items go with the module';
  assert (select count(*) from public.bom_allocations) = 1, 'allocations go with the module';
  assert (select count(*) from public.bom_parts) = 1, 'the part stays';
  assert (select module_id is null from public.firmware_configs), 'firmware file stays, untagged';
end $$;

-- another user sees and changes nothing
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
do $$ begin
  assert (select count(*) from public.project_modules) = 0, 'modules are private';
  assert (select count(*) from public.bom_parts) = 0, 'parts are private';
  assert (select count(*) from public.review_items) = 0, 'review items are private';
  assert (select count(*) from public.firmware_versions) = 0, 'firmware is private';
  begin insert into public.project_modules (project_id, key, name) values ('10000000-0000-0000-0000-0000000000c1', 'sneaky', 'x'); assert false, 'cannot add to someone else''s project'; exception when insufficient_privilege or check_violation then null; end;
  begin insert into public.bom_parts (project_id, name) values ('10000000-0000-0000-0000-0000000000c1', 'x'); assert false, 'cannot add parts to someone else''s project'; exception when insufficient_privilege or check_violation then null; end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c3');
do $$ begin
  assert (select count(*) from public.bom_parts) = 0 and (select count(*) from public.firmware_configs) = 0 and (select count(*) from public.build_phase_deps) = 0 and (select count(*) from public.review_items) = 0, 'everything goes with the project';
end $$;
reset role;
do $$ begin raise notice 'smart workbench tests ok'; end $$;
