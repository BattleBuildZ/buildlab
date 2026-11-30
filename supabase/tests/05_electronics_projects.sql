-- Behavioural tests for migration 0007 (electronics projects, experiments and completion criteria).
-- Run after 0001-0007. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'i@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'j@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f2');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000f1', 'Vacuum Center');
insert into public.electronics_projects (project_id, code, platform, firmware, difficulty, dev_status)
  values ('10000000-0000-0000-0000-0000000000f1', 'ELEC-001', 'esp32', 'esphome', 'beginner_intermediate', 'planning');
insert into public.project_experiments (id, project_id, number, name, steps)
  values ('70000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 1, 'Blink', '[{"text":"Flash","done":false}]'::jsonb);
insert into public.project_criteria (id, project_id, text) values ('71000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'Connects to Wi-Fi');

do $$ begin
  assert (select enabled_tabs from public.electronics_projects) = '{components,experiments,criteria}', 'default tabs';
  assert (select status from public.project_experiments) = 'not_started', 'experiments start not started';
  assert (select met from public.project_criteria) = false, 'criteria start unmet';
  -- the same code cannot be used twice by one person
  begin
    insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000f2', 'Second');
    insert into public.electronics_projects (project_id, code) values ('10000000-0000-0000-0000-0000000000f2', 'ELEC-001');
    assert false, 'duplicate code must be refused';
  exception when unique_violation then null; end;
  -- codes must look like ELEC-001
  begin
    update public.electronics_projects set code = 'nope' where code = 'ELEC-001';
    assert false, 'bad code must be refused';
  exception when check_violation then null; end;
  -- experiment numbers are unique within a project
  begin
    insert into public.project_experiments (project_id, number, name) values ('10000000-0000-0000-0000-0000000000f1', 1, 'Again');
    assert false, 'duplicate experiment number must be refused';
  exception when unique_violation then null; end;
  begin
    insert into public.project_experiments (project_id, number, name, status) values ('10000000-0000-0000-0000-0000000000f1', 2, 'Odd', 'done');
    assert false, 'unknown status must be refused';
  exception when check_violation then null; end;
  update public.project_experiments set status = 'passed', actual_result = 'ok';
  assert (select status from public.project_experiments) = 'passed', 'status can change';
  assert (select updated_at > created_at from public.project_experiments), 'updated_at moves';
end $$;

-- another person sees and changes nothing, and cannot attach rows to this project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$ begin
  assert (select count(*) from public.electronics_projects) = 0, 'projects hidden';
  assert (select count(*) from public.project_experiments) = 0, 'experiments hidden';
  assert (select count(*) from public.project_criteria) = 0, 'criteria hidden';
  update public.project_criteria set met = true;
  delete from public.project_experiments;
  begin
    insert into public.project_criteria (project_id, text) values ('10000000-0000-0000-0000-0000000000f1', 'sneaky');
    assert false, 'cannot add to another person''s project';
  exception when insufficient_privilege or check_violation then null; end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
do $$ begin
  assert (select met from public.project_criteria) = false, 'the other person changed nothing';
  assert (select count(*) from public.project_experiments) = 1, 'the other person deleted nothing';
end $$;

-- deleting the project removes all of it
delete from public.projects where id = '10000000-0000-0000-0000-0000000000f1';
do $$ begin
  assert (select count(*) from public.electronics_projects) = 0, 'details cascade';
  assert (select count(*) from public.project_experiments) = 0, 'experiments cascade';
  assert (select count(*) from public.project_criteria) = 0, 'criteria cascade';
end $$;
select 'ok 05_electronics_projects';
