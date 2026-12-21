-- Behavioural tests for migration 0011 (import keys, in-cart status, test results, import runs).
-- Run after 0001-0011. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'u1@example.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'u2@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d2');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000d1', 'Dust Collection'), ('10000000-0000-0000-0000-0000000000d2', 'Other');
insert into public.project_modules (id, project_id, key, name) values ('d1000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000d1', 'selector', 'Selector');

-- import keys are unique per project, but may repeat across projects and may be absent on many rows
insert into public.bom_parts (project_id, name, import_key) values ('10000000-0000-0000-0000-0000000000d1', 'Uno', 'r:part:uno');
insert into public.bom_parts (project_id, name, import_key) values ('10000000-0000-0000-0000-0000000000d2', 'Uno', 'r:part:uno');
insert into public.bom_parts (project_id, name) values ('10000000-0000-0000-0000-0000000000d1', 'No key 1'), ('10000000-0000-0000-0000-0000000000d1', 'No key 2');
do $$ begin
  begin insert into public.bom_parts (project_id, name, import_key) values ('10000000-0000-0000-0000-0000000000d1', 'Dup', 'r:part:uno'); assert false, 'import key must be unique per project'; exception when unique_violation then null; end;
  begin insert into public.bom_parts (project_id, name, status) values ('10000000-0000-0000-0000-0000000000d1', 'Bad', 'shipped'); assert false, 'unknown status refused'; exception when check_violation then null; end;
end $$;
-- the old statuses still work, plus in_cart
insert into public.bom_parts (project_id, name, status, pack_size, measured_fit, archived_at, archive_reason) values
  ('10000000-0000-0000-0000-0000000000d1', 'Switches', 'in_cart', 10, null, null, null),
  ('10000000-0000-0000-0000-0000000000d1', 'Old Mega', 'planned', null, null, now(), 'Replaced by the Uno');
do $$ begin
  assert (select status from public.bom_parts where name = 'Switches') = 'in_cart', 'in_cart accepted';
  assert (select pack_size from public.bom_parts where name = 'Switches') = 10, 'pack size stored';
  assert (select measured_fit is null from public.bom_parts where name = 'Switches'), 'unmeasured fit stays null';
  assert (select archived_at is not null from public.bom_parts where name = 'Old Mega'), 'archived part stays';
end $$;

-- tests carry a result, defaulting to pending; ticked tests from before 0011 are passes
insert into public.module_items (project_id, module_id, kind, title, import_key, group_label) values
  ('10000000-0000-0000-0000-0000000000d1', 'd1000000-0000-0000-0000-000000000001', 'test', 'Uno reads D2', 'r:test:d2', 'Uno input test');
do $$ begin
  assert (select result from public.module_items where import_key = 'r:test:d2') = 'pending', 'new tests start pending';
  assert (select observed is null and operator is null and tested_on is null and firmware_version is null and evidence_url is null from public.module_items where import_key = 'r:test:d2'), 'result fields start empty';
  begin update public.module_items set result = 'maybe' where import_key = 'r:test:d2'; assert false, 'unknown result refused'; exception when check_violation then null; end;
end $$;
update public.module_items set result = 'blocked', observed = 'Waiting for the board', operator = 'Dara', tested_on = '2026-12-21', firmware_version = '0.1' where import_key = 'r:test:d2';
do $$ begin assert (select result = 'blocked' and tested_on = date '2026-12-21' from public.module_items where import_key = 'r:test:d2'), 'result saved'; end $$;

-- import runs: insert and read yours; no updates; delete yours; summary must be an object
insert into public.import_runs (project_id, revision, summary) values ('10000000-0000-0000-0000-0000000000d1', 'dust-selector-uno-v2', '{"created":3}');
do $$ begin
  assert (select count(*) from public.import_runs) = 1, 'run recorded';
  begin insert into public.import_runs (project_id, revision) values ('10000000-0000-0000-0000-0000000000d1', 'Bad Revision!'); assert false, 'revision must be a slug'; exception when check_violation then null; end;
  begin insert into public.import_runs (project_id, revision, summary) values ('10000000-0000-0000-0000-0000000000d1', 'ok-rev', '[1]'); assert false, 'summary must be an object'; exception when check_violation then null; end;
end $$;
update public.import_runs set revision = 'changed';
do $$ begin assert (select revision from public.import_runs) = 'dust-selector-uno-v2', 'runs cannot be edited'; end $$;

-- another user sees and changes nothing, and cannot record runs against this project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
do $$ begin
  assert (select count(*) from public.import_runs) = 0, 'runs are private';
  begin insert into public.import_runs (project_id, revision) values ('10000000-0000-0000-0000-0000000000d1', 'sneaky'); assert false, 'cannot record on another project'; exception when insufficient_privilege or check_violation then null; end;
end $$;
delete from public.import_runs;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$ begin assert (select count(*) from public.import_runs) = 1, 'another user could not delete the run'; end $$;
delete from public.import_runs;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d2');
reset role;
do $$ begin raise notice 'project update tests ok'; end $$;
