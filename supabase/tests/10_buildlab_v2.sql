-- Behavioural tests for migration 0012 (BuildLab 2.0: steps, blocks, checks, revisions, runs, imports). Run after 0001-0012. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'v1@example.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'v2@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e2', '10000000-0000-0000-0000-0000000000e3');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000e1', 'Stool'), ('10000000-0000-0000-0000-0000000000e3', 'Other of mine');
-- two steps made the V1 way: no sort key, one already completed
insert into public.build_steps (id, project_id, title, instructions, sort_order, completed_at) values
  ('e1000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000e1', 'Cut the legs', 'Four legs', 1, now()),
  ('e1000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000e1', 'Sand', null, 2, null);

do $$ declare n integer; run uuid; begin
  -- V1 steps get sort keys in their existing order, once
  n := public.v2_ensure_sort_keys('10000000-0000-0000-0000-0000000000e1');
  assert n = 2, 'two V1 steps keyed';
  assert public.v2_ensure_sort_keys('10000000-0000-0000-0000-0000000000e1') = 0, 'keys are not reassigned';
  assert (select sort_key from public.build_steps where title = 'Cut the legs') < (select sort_key from public.build_steps where title = 'Sand'), 'order kept';
  -- the primary run carries V1 completion over, and mirrors back
  run := public.v2_primary_run('10000000-0000-0000-0000-0000000000e1');
  assert run = public.v2_primary_run('10000000-0000-0000-0000-0000000000e1'), 'one primary run';
  assert (select status = 'done' and source = 'v1' from public.step_results where run_id = run and step_id = 'e1000000-0000-0000-0000-000000000001'), 'V1 completion seeded as done';
  assert (select count(*) from public.step_results where run_id = run) = 1, 'only completed steps seeded';
end $$;

-- ---- write a step: blocks and checks keep their ids across edits and reorders
do $$ declare rev integer; b1 uuid := 'b1000000-0000-0000-0000-000000000001'; b2 uuid := 'b1000000-0000-0000-0000-000000000002'; c1 uuid := 'c1000000-0000-0000-0000-000000000001'; begin
  rev := public.v2_write_step('e1000000-0000-0000-0000-000000000002', jsonb_build_object(
    'title', 'Sand all faces',
    'blocks', jsonb_build_array(
      jsonb_build_object('id', b1, 'type', 'warning', 'text', 'Wear a dust mask.'),
      jsonb_build_object('id', b2, 'type', 'action', 'text', 'Sand with 120 grit.')),
    'checks', jsonb_build_array(jsonb_build_object('id', c1, 'text', 'Edges softened', 'required', true))), 1, 'test');
  assert rev = 2, 'content change makes revision 2';
  assert (select count(*) from public.step_revisions where step_id = 'e1000000-0000-0000-0000-000000000002') = 2, 'before and after snapshots';
  assert (select revision from public.build_steps where id = 'e1000000-0000-0000-0000-000000000002') = 2, 'step revision bumped';
  -- same content again: no new revision
  rev := public.v2_write_step('e1000000-0000-0000-0000-000000000002', jsonb_build_object('title', 'Sand all faces'), 2, null);
  assert rev = 2, 'no change, no revision';
  -- swap the blocks: same ids, new order
  rev := public.v2_write_step('e1000000-0000-0000-0000-000000000002', jsonb_build_object('blocks', jsonb_build_array(
      jsonb_build_object('id', b2, 'type', 'action', 'text', 'Sand with 120 grit.'),
      jsonb_build_object('id', b1, 'type', 'warning', 'text', 'Wear a dust mask.'))), 2, 'reorder');
  assert rev = 3, 'reordering is a revision';
  assert (select id from public.step_blocks where step_id = 'e1000000-0000-0000-0000-000000000002' order by sort_key collate "C" limit 1) = b2, 'order changed, ids kept';
  assert (select count(*) from public.step_blocks where step_id = 'e1000000-0000-0000-0000-000000000002') = 2, 'no duplicated blocks';
  -- stale editor is refused
  begin perform public.v2_write_step('e1000000-0000-0000-0000-000000000002', jsonb_build_object('title', 'Stale'), 1, null); assert false, 'stale revision refused'; exception when sqlstate 'P0001' then null; end;
  assert (select title from public.build_steps where id = 'e1000000-0000-0000-0000-000000000002') = 'Sand all faces', 'stale edit changed nothing';
  -- a block id of another step cannot be taken over
  begin perform public.v2_write_step('e1000000-0000-0000-0000-000000000001', jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('id', b1, 'type', 'text', 'text', 'x'))), null, null); assert false, 'block id hijack refused'; exception when check_violation then null; end;
  begin perform public.v2_write_step('e1000000-0000-0000-0000-000000000002', jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('type', 'bogus', 'text', 'x'))), null, null); assert false, 'bad block type refused'; exception when check_violation then null; end;
end $$;

-- ---- resources and revisions
insert into public.resources (id, project_id, kind, title) values ('f1000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000e1', 'code', 'Test.ino');
insert into public.resources (id, project_id, kind, title) values ('f1000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-0000000000e3', 'code', 'Elsewhere.ino');
do $$ declare n integer; begin
  n := public.v2_add_revision('f1000000-0000-0000-0000-000000000001', 'void setup(){}', 0, 'first');
  assert n = 1, 'first revision';
  assert public.v2_add_revision('f1000000-0000-0000-0000-000000000001', 'void setup(){}', 1, null) = 1, 'identical text adds nothing';
  n := public.v2_add_revision('f1000000-0000-0000-0000-000000000001', 'void setup(){ }', 1, null);
  assert n = 2, 'second revision';
  begin perform public.v2_add_revision('f1000000-0000-0000-0000-000000000001', 'x', 1, null); assert false, 'stale code edit refused'; exception when sqlstate 'P0001' then null; end;
  update public.resource_revisions set body = 'changed' where revision = 1;
  assert (select body from public.resource_revisions where revision = 1) = 'void setup(){}', 'revisions cannot be edited';
  delete from public.resource_revisions where revision = 1;
  assert (select count(*) from public.resource_revisions where resource_id = 'f1000000-0000-0000-0000-000000000001') = 2, 'revisions cannot be deleted';
  -- a block links a resource and captures its revision; another project's resource is refused
  perform public.v2_write_step('e1000000-0000-0000-0000-000000000001', jsonb_build_object('blocks', jsonb_build_array(
    jsonb_build_object('type', 'resource', 'text', 'Open the sketch', 'resource_id', 'f1000000-0000-0000-0000-000000000001'))), null, null);
  assert (select captured_revision from public.step_blocks where step_id = 'e1000000-0000-0000-0000-000000000001') = 2, 'captured the current revision';
  begin perform public.v2_write_step('e1000000-0000-0000-0000-000000000001', jsonb_build_object('blocks', jsonb_build_array(
    jsonb_build_object('type', 'resource', 'text', 'x', 'resource_id', 'f1000000-0000-0000-0000-000000000003'))), null, null); assert false, 'resource of another project refused'; exception when check_violation then null; end;
  -- a linked resource cannot be deleted from under a step
  begin delete from public.resources where id = 'f1000000-0000-0000-0000-000000000001'; assert false, 'linked resource cannot be deleted'; exception when foreign_key_violation then null; end;
  begin insert into public.resources (project_id, kind, title, path) values ('10000000-0000-0000-0000-0000000000e1', 'file', 'x', '../etc/passwd'); assert false, 'unsafe path refused'; exception when check_violation then null; end;
  begin insert into public.resources (project_id, kind, title, ref_table) values ('10000000-0000-0000-0000-0000000000e1', 'part', 'x', 'projects'); assert false, 'ref table needs an id and must be allowed'; exception when check_violation then null; end;
end $$;

-- ---- dependencies: no loops, no other project
do $$ declare a uuid := 'e1000000-0000-0000-0000-000000000001'; b uuid := 'e1000000-0000-0000-0000-000000000002'; begin
  perform public.v2_set_requires(b, array[a]);
  assert (select count(*) from public.step_dependencies) = 1, 'dependency saved';
  begin perform public.v2_set_requires(a, array[b]); assert false, 'loop refused'; exception when check_violation then null; end;
  begin perform public.v2_set_requires(a, array[a]); assert false, 'self dependency refused'; exception when check_violation then null; end;
  insert into public.build_steps (id, project_id, title) values ('e3000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000e3', 'Elsewhere');
  begin perform public.v2_set_requires(b, array['e3000000-0000-0000-0000-000000000001'::uuid]); assert false, 'cross-project dependency refused'; exception when check_violation then null; end;
end $$;

-- ---- move, duplicate
do $$ declare nid uuid; a uuid := 'e1000000-0000-0000-0000-000000000001'; b uuid := 'e1000000-0000-0000-0000-000000000002'; begin
  perform public.v2_move_step(a, null, 'zzz');
  assert (select sort_key from public.build_steps where id = a) = 'zzz', 'only the key moved';
  assert (select sort_order from public.build_steps where id = a) > (select sort_order from public.build_steps where id = b), 'V1 order follows';
  assert (select count(*) from public.step_blocks where step_id = a) = 1, 'blocks stayed with their step';
  nid := public.v2_duplicate_step(b, 'zzzz');
  assert nid <> b, 'duplicate has its own id';
  assert (select count(*) from public.step_blocks where step_id = nid) = 2 and (select count(*) from public.step_checks where step_id = nid) = 1, 'blocks and checks copied';
  assert not exists (select 1 from public.step_blocks x join public.step_blocks y on x.id = y.id and x.step_id <> y.step_id), 'fresh block ids';
  assert not exists (select 1 from public.step_checks x join public.step_checks y on x.id = y.id and x.step_id <> y.step_id), 'fresh check ids';
  assert (select completed_at is null from public.build_steps where id = nid), 'completion not copied';
  assert (select count(*) from public.step_results where step_id = nid) = 0, 'no results copied';
  assert (select count(*) from public.step_dependencies where step_id = nid) = 1, 'dependencies copied';
end $$;

-- ---- Workshop Mode rules
do $$ declare run uuid := public.v2_primary_run('10000000-0000-0000-0000-0000000000e1'); b uuid := 'e1000000-0000-0000-0000-000000000002'; a uuid := 'e1000000-0000-0000-0000-000000000001';
  c1 uuid := 'c1000000-0000-0000-0000-000000000001'; r jsonb; msg text; begin
  perform public.v2_reopen_step(run, a);
  assert (select completed_at is null from public.build_steps where id = a), 'reopen mirrors to V1';
  begin perform public.v2_complete_step(run, b); assert false, 'blocked by prerequisite';
  exception when sqlstate 'P0001' then get stacked diagnostics msg = message_text; assert msg like 'Blocked: finish%', 'names the step: ' || msg; end;
  -- completing the prerequisite (no required checks) mirrors to V1 and moves the cursor to the next step
  r := public.v2_complete_step(run, a);
  assert (select completed_at is not null from public.build_steps where id = a), 'completion mirrors to V1';
  assert (select step_revision = (select revision from public.build_steps where id = a) from public.step_results where run_id = run and step_id = a), 'result records the reviewed revision';
  assert (r->>'next_step_id') is not null, 'next step offered';
  assert (select step_id from public.build_cursors where run_id = run and user_id = auth.uid()) = (r->>'next_step_id')::uuid, 'cursor saved';
  -- required check blocks completion until ticked
  begin perform public.v2_complete_step(run, b); assert false, 'required check';
  exception when sqlstate 'P0001' then get stacked diagnostics msg = message_text; assert msg like 'Required check not done%', 'check named: ' || msg; end;
  perform public.v2_save_progress(run, b, jsonb_build_object(c1::text, true), '{}');
  perform public.v2_save_progress(run, b, jsonb_build_object('c2000000-0000-0000-0000-000000000009', false), '{}');
  assert (select checks->>c1::text from public.step_results where run_id = run and step_id = b) = 'true', 'quick saves merge, nothing lost';
  -- a reading must be present and in range
  perform public.v2_write_step(b, jsonb_build_object('checks', jsonb_build_array(
    jsonb_build_object('id', c1, 'text', 'Edges softened', 'required', true),
    jsonb_build_object('id', 'c1000000-0000-0000-0000-000000000002', 'kind', 'reading', 'text', 'Thickness', 'required', true, 'unit', 'mm', 'min_value', 17.5, 'max_value', 18.5))), null, null);
  begin perform public.v2_complete_step(run, b); assert false, 'reading needed';
  exception when sqlstate 'P0001' then get stacked diagnostics msg = message_text; assert msg like 'Enter a reading%', msg; end;
  perform public.v2_save_progress(run, b, '{}', jsonb_build_object('c1000000-0000-0000-0000-000000000002', jsonb_build_object('value', 19, 'unit', 'mm')));
  begin perform public.v2_complete_step(run, b); assert false, 'reading out of range';
  exception when sqlstate 'P0001' then get stacked diagnostics msg = message_text; assert msg like 'Reading is above%', msg; end;
  perform public.v2_save_progress(run, b, '{}', jsonb_build_object('c1000000-0000-0000-0000-000000000002', jsonb_build_object('value', 18, 'unit', 'mm')));
  -- skipping needs an optional step and a reason
  begin perform public.v2_complete_step(run, b, 'no time'); assert false, 'only optional steps skip';
  exception when sqlstate '23514' then null; end;
  r := public.v2_complete_step(run, b);
  assert (select status = 'done' from public.step_results where run_id = run and step_id = b), 'completed with all checks and readings';
  -- a later content change shows as a newer revision than the result
  perform public.v2_write_step(b, jsonb_build_object('title', 'Sand all faces, then wipe'), null, 'edit');
  assert (select s.revision > r2.step_revision from public.build_steps s join public.step_results r2 on r2.step_id = s.id and r2.run_id = run where s.id = b), 'review needed: step is newer than its result';
  assert (select status = 'done' from public.step_results where run_id = run and step_id = b), 'earlier result is kept';
  -- issue report can block a step
  perform public.v2_report_issue(run, 'e1000000-0000-0000-0000-000000000002', 'Board warped', false);
  assert (select count(*) from public.step_notes where kind = 'issue') = 1, 'issue logged';
end $$;

-- a linked file that was never provided blocks completion
insert into public.resources (id, project_id, kind, title) values ('f1000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000e1', 'code', 'Missing.ino');
do $$ declare run uuid := public.v2_primary_run('10000000-0000-0000-0000-0000000000e1'); st uuid := gen_random_uuid(); msg text; begin
  insert into public.build_steps (id, project_id, title, sort_key) values (st, '10000000-0000-0000-0000-0000000000e1', 'Needs the file', 'zzzzz');
  perform public.v2_write_step(st, jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('type', 'resource', 'text', 'open', 'resource_id', 'f1000000-0000-0000-0000-000000000002'))), null, null);
  begin perform public.v2_complete_step(run, st); assert false, 'missing file blocks';
  exception when sqlstate 'P0001' then get stacked diagnostics msg = message_text; assert msg like 'A linked file is missing%', msg; end;
end $$;

-- ---- import apply, map uniqueness, undo
do $$ declare bt uuid := gen_random_uuid(); sid uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); gid uuid := gen_random_uuid(); bid uuid := gen_random_uuid(); n integer; begin
  insert into public.import_batches (id, project_id, source_key, source_kind, source_text, source_digest) values (bt, '10000000-0000-0000-0000-0000000000e1', 'sample', 'json', '{}', 'd1');
  perform public.v2_apply_import(bt, jsonb_build_object(
    'groups', jsonb_build_array(jsonb_build_object('id', gid, 'name', 'Imported', 'create', true)),
    'resources', jsonb_build_array(jsonb_build_object('id', rid, 'create', true, 'kind', 'code', 'title', 'Imp.ino', 'body', 'int x;', 'expected_revision', 0)),
    'steps', jsonb_build_array(jsonb_build_object('id', sid, 'create', true, 'sort_key', 'yyyyy', 'doc', jsonb_build_object('title', 'Imported step', 'group_id', gid,
        'blocks', jsonb_build_array(jsonb_build_object('id', bid, 'type', 'resource', 'text', 'open', 'resource_id', rid)), 'checks', '[]'::jsonb))),
    'requires', jsonb_build_array(jsonb_build_object('step', sid, 'requires', jsonb_build_array('e1000000-0000-0000-0000-000000000001'))),
    'map', jsonb_build_array(jsonb_build_object('type', 'step', 'external_id', 's1', 'internal_id', sid, 'snapshot', '{"title":"Imported step"}', 'digest', 'x'),
                              jsonb_build_object('type', 'resource', 'external_id', 'r1', 'internal_id', rid, 'snapshot', '{}', 'digest', 'y')),
    'undo', jsonb_build_object('created_steps', jsonb_build_array(sid), 'created_resources', jsonb_build_array(rid), 'updated_steps', '[]'::jsonb),
    'summary', jsonb_build_object('created', 1)));
  assert (select status from public.import_batches where id = bt) = 'applied', 'batch applied';
  assert (select current_revision from public.resources where id = rid) = 1, 'resource body became revision 1';
  assert (select count(*) from public.step_dependencies where step_id = sid) = 1, 'requires set after steps exist';
  assert (select count(*) from public.import_map where source_key = 'sample') = 2, 'map written';
  begin perform public.v2_apply_import(bt, '{}'); assert false, 'applied twice refused'; exception when sqlstate 'P0001' then null; end;
  begin insert into public.import_map (project_id, source_key, item_type, external_id, internal_id) values ('10000000-0000-0000-0000-0000000000e1', 'sample', 'step', 's1', gen_random_uuid()); assert false, 'map unique'; exception when unique_violation then null; end;
  -- a failing plan changes nothing
  insert into public.import_batches (id, project_id, source_key, source_kind, source_text, source_digest) values ('b9000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-0000000000e1', 'sample2', 'json', '{}', 'd2');
  n := (select count(*) from public.build_steps);
  begin
    perform public.v2_apply_import('b9000000-0000-0000-0000-000000000009', jsonb_build_object(
      'steps', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'create', true, 'sort_key', 'x1', 'doc', jsonb_build_object('title', 'Will be rolled back')),
                                 jsonb_build_object('id', gen_random_uuid(), 'create', true, 'sort_key', 'x2', 'doc', jsonb_build_object('title', '   ')))));
    assert false, 'blank title refused';
  exception when check_violation then null; end;
  assert (select count(*) from public.build_steps) = n, 'failed apply wrote nothing';
  assert (select status from public.import_batches where id = 'b9000000-0000-0000-0000-000000000009') = 'draft', 'batch still a draft';
  perform public.v2_undo_import(bt);
  assert (select archived_at is not null from public.build_steps where id = sid), 'undo archives created steps';
  assert (select archived_at is not null from public.resources where id = rid), 'undo archives created resources';
  assert (select count(*) from public.import_map where source_key = 'sample') = 0, 'undo frees the map';
  assert (select status from public.import_batches where id = bt) = 'undone', 'batch undone';
end $$;

-- ---- another account sees and changes nothing of mine, and cannot attach to it
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000e2', 'Theirs');
do $$ declare n integer; begin
  assert (select count(*) from public.step_blocks) = 0 and (select count(*) from public.resources) = 0 and (select count(*) from public.step_results) = 0
     and (select count(*) from public.build_runs) = 0 and (select count(*) from public.import_batches) = 0 and (select count(*) from public.step_revisions) = 0, 'V2 data is private';
  begin insert into public.resources (project_id, kind, title) values ('10000000-0000-0000-0000-0000000000e1', 'code', 'sneaky'); assert false, 'cannot add to my project'; exception when insufficient_privilege or check_violation then null; end;
  begin perform public.v2_write_step('e1000000-0000-0000-0000-000000000001', jsonb_build_object('title', 'hijack'), null, null); assert false, 'cannot edit my step'; exception when sqlstate 'P0002' then null; end;
  -- their step cannot link my resource
  insert into public.build_steps (id, project_id, title) values ('e2000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000e2', 'Theirs');
  begin perform public.v2_write_step('e2000000-0000-0000-0000-000000000001', jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('type', 'resource', 'text', 'x', 'resource_id', 'f1000000-0000-0000-0000-000000000001'))), null, null);
    assert false, 'cannot attach my resource'; exception when check_violation then null; end;
  begin perform public.v2_primary_run('10000000-0000-0000-0000-0000000000e1'); assert false, 'cannot open a run on my project'; exception when sqlstate 'P0002' or insufficient_privilege or check_violation then null; end;
end $$;
delete from public.projects where id = '10000000-0000-0000-0000-0000000000e2';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e3');
do $$ begin
  assert (select count(*) from public.step_blocks) = 0 and (select count(*) from public.resources) = 0 and (select count(*) from public.import_map) = 0 and (select count(*) from public.build_runs) = 0, 'deleting the project removes V2 data';
end $$;
reset role;
do $$ begin raise notice 'buildlab v2 tests ok'; end $$;
