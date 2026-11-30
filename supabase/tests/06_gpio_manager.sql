-- Behavioural tests for migration 0008 (GPIO Manager). Run after 0001-0008. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'k@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'l@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a2');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000a1', 'Vacuum');
insert into public.electronics_projects (project_id, code) values ('10000000-0000-0000-0000-0000000000a1', 'ELEC-001');
insert into public.project_experiments (id, project_id, number, name) values ('70000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', 1, 'Buttons');
insert into public.gpio_configurations (id, project_id, name) values ('80000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', 'Prototype V1');
insert into public.electronics_project_boards (id, project_id, name, board_key) values ('81000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', 'My ESP32', 'esp32-devkitc-v4');
-- a connection with no pin yet, then one on a pin
insert into public.gpio_assignments (id, project_id, configuration_id, board_id, signal_name, function) values
  ('90000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 'Router button', 'digital_input');
insert into public.gpio_assignments (id, project_id, configuration_id, board_id, gpio, signal_name, function, direction, status, experiment_id) values
  ('90000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 32, 'Sander button', 'digital_input', 'input', 'assigned', '70000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select status from public.gpio_assignments where id = '90000000-0000-0000-0000-0000000000a1') = 'not_assigned', 'a planned connection starts not assigned';
  -- a pin needs a function, and a pinned connection cannot stay "not assigned"
  begin insert into public.gpio_assignments (project_id, configuration_id, board_id, gpio, signal_name, function, status) values ('10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 4, 'x', null, 'assigned'); assert false, 'pin without function refused'; exception when check_violation then null; end;
  begin insert into public.gpio_assignments (project_id, configuration_id, board_id, gpio, signal_name, function) values ('10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 4, 'x', 'digital_input'); assert false, 'pinned but not assigned refused'; exception when check_violation then null; end;
  begin insert into public.gpio_assignments (project_id, configuration_id, board_id, gpio, signal_name, function, status) values ('10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 4, 'x', 'teleport', 'assigned'); assert false, 'unknown function refused'; exception when check_violation then null; end;
  -- the same pin twice is allowed in the database (an I2C bus can share a pin); the app decides what is a conflict
  insert into public.gpio_assignments (project_id, configuration_id, board_id, gpio, signal_name, function, status) values ('10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 21, 'OLED SDA', 'i2c_sda', 'assigned');
  insert into public.gpio_assignments (project_id, configuration_id, board_id, gpio, signal_name, function, status) values ('10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 21, 'Sensor SDA', 'i2c_sda', 'assigned');
end $$;

-- test results are kept when the connection is deleted, and cannot be edited or deleted by the user
insert into public.gpio_test_results (id, project_id, assignment_id, outcome, snapshot) values ('a0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', '90000000-0000-0000-0000-0000000000a2', 'passed', '{"gpio":32}'::jsonb);
do $$ begin
  update public.gpio_test_results set outcome = 'failed';
  assert (select outcome from public.gpio_test_results) = 'passed', 'results cannot be edited';
  delete from public.gpio_test_results;
  assert (select count(*) from public.gpio_test_results) = 1, 'results cannot be deleted';
  delete from public.gpio_assignments where id = '90000000-0000-0000-0000-0000000000a2';
  assert (select count(*) from public.gpio_test_results where assignment_id is null) = 1, 'the result stays after the connection is deleted';
  assert (select snapshot->>'gpio' from public.gpio_test_results) = '32', 'with what was tested';
end $$;

-- another person sees and changes nothing, and cannot attach rows to this project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
do $$ begin
  assert (select count(*) from public.gpio_assignments) = 0, 'assignments hidden';
  assert (select count(*) from public.electronics_project_boards) = 0, 'boards hidden';
  assert (select count(*) from public.gpio_configurations) = 0, 'configurations hidden';
  assert (select count(*) from public.gpio_test_results) = 0, 'results hidden';
  update public.gpio_assignments set signal_name = 'hijacked';
  delete from public.electronics_project_boards;
  begin insert into public.gpio_assignments (project_id, configuration_id, board_id, signal_name) values ('10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 'sneaky'); assert false, 'cannot add to another person''s project'; exception when insufficient_privilege or check_violation then null; end;
  begin insert into public.gpio_test_results (project_id, outcome) values ('10000000-0000-0000-0000-0000000000a1', 'passed'); assert false, 'cannot add results to another person''s project'; exception when insufficient_privilege or check_violation then null; end;
end $$;

-- a connection cannot point at a board that belongs to a different project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000a2', 'Other');
do $$ begin
  begin insert into public.gpio_assignments (project_id, configuration_id, board_id, signal_name) values ('10000000-0000-0000-0000-0000000000a2', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 'cross'); assert false, 'cross-project board refused'; exception when insufficient_privilege or check_violation then null; end;
  assert (select count(*) from public.gpio_assignments where signal_name = 'hijacked') = 0, 'the other person changed nothing';
  assert (select count(*) from public.electronics_project_boards) = 1, 'and deleted nothing';
end $$;

-- an experiment that is deleted just unlinks the connection
insert into public.gpio_assignments (id, project_id, configuration_id, board_id, gpio, signal_name, function, status, experiment_id) values ('90000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', '81000000-0000-0000-0000-0000000000a1', 33, 'Saw button', 'digital_input', 'assigned', '70000000-0000-0000-0000-0000000000a1');
delete from public.project_experiments where id = '70000000-0000-0000-0000-0000000000a1';
do $$ begin assert (select experiment_id from public.gpio_assignments where id = '90000000-0000-0000-0000-0000000000a3') is null, 'connection survives the experiment'; end $$;

-- deleting the project removes everything, results included
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a2');
do $$ begin
  assert (select count(*) from public.gpio_assignments) = 0 and (select count(*) from public.electronics_project_boards) = 0 and (select count(*) from public.gpio_configurations) = 0 and (select count(*) from public.gpio_test_results) = 0, 'everything cascades';
end $$;
select 'ok 06_gpio_manager';
