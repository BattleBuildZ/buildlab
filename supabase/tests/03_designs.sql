-- Behavioural tests for migration 0005 (saved 3D designs). Run after 0001-0005, 01_behavior.sql and 02_model.sql.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'e@example.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'f@example.com');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000d1', 'Design project');

-- a design is owned by the signed in user, starts empty at revision 1, and needs a name
insert into public.designs (id, name) values ('60000000-0000-0000-0000-0000000000d1', 'Bracket v1');
do $$ begin
  assert (select owner_id from public.designs) = '00000000-0000-0000-0000-0000000000d1', 'owner stamped from auth.uid()';
  assert (select revision from public.designs) = 1, 'revision starts at 1';
  assert (select jsonb_array_length(doc->'bodies') from public.designs) = 0, 'default design is empty';
  assert (select project_id from public.designs) is null, 'not attached to a project at first';
  begin insert into public.designs (name) values ('   '); assert false, 'a blank name must be refused';
  exception when check_violation then null; end;
  begin insert into public.designs (name) values (repeat('x', 161)); assert false, 'a name over 160 characters must be refused';
  exception when check_violation then null; end;
  begin update public.designs set doc = '[]'::jsonb; assert false, 'a non-object document must be refused';
  exception when check_violation then null; end;
end $$;

-- attach to your own project, then detach
update public.designs set project_id = '10000000-0000-0000-0000-0000000000d1' where id = '60000000-0000-0000-0000-0000000000d1';
do $$ begin assert (select project_id from public.designs) = '10000000-0000-0000-0000-0000000000d1', 'attached'; end $$;

-- another user sees nothing, cannot change it, cannot delete it, cannot attach their own design to your project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
do $$
declare n int;
begin
  assert (select count(*) from public.designs) = 0, 'another user sees none of your designs';
  update public.designs set name = 'stolen'; get diagnostics n = row_count; assert n = 0, 'another user cannot rename';
  delete from public.designs; get diagnostics n = row_count; assert n = 0, 'another user cannot delete';
  begin
    insert into public.designs (name, project_id) values ('Sneaky', '10000000-0000-0000-0000-0000000000d1');
    assert false, 'attaching to someone else''s project must be refused';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.designs (owner_id, name) values ('00000000-0000-0000-0000-0000000000d1', 'Forged owner');
    assert false, 'inserting a design for another owner must be refused';
  exception when insufficient_privilege then null; end;
end $$;
insert into public.designs (id, name) values ('60000000-0000-0000-0000-0000000000d2', 'Other user design');
do $$ begin
  begin
    update public.designs set project_id = '10000000-0000-0000-0000-0000000000d1';
    assert false, 'moving your design onto someone else''s project must be refused';
  exception when insufficient_privilege then null; end;
end $$;

-- back to the owner: print parts keep one row per design body, and the Workbench columns stay untouched
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into public.print_parts (id, project_id, name, quantity, design_id, design_body_id, design_synced)
  values ('70000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d1', 'Bracket', 2, '60000000-0000-0000-0000-0000000000d1', 'body-1', '{"name":"Bracket","quantity":2}');
do $$ begin
  assert (select model_key from public.print_parts where id = '70000000-0000-0000-0000-0000000000d1') is null, 'design parts never use model_key';
  begin
    insert into public.print_parts (project_id, name, design_id, design_body_id) values ('10000000-0000-0000-0000-0000000000d1', 'Dup', '60000000-0000-0000-0000-0000000000d1', 'body-1');
    assert false, 'a second part for the same design body must fail';
  exception when unique_violation then null; end;
end $$;
insert into public.print_parts (project_id, name) values ('10000000-0000-0000-0000-0000000000d1', 'Manual one');
insert into public.print_parts (project_id, name) values ('10000000-0000-0000-0000-0000000000d1', 'Manual two');
-- a generated STL for the part uses the same single-generated-file rule as the Workbench
insert into public.print_files (print_part_id, kind, filename, url, model_hash) values ('70000000-0000-0000-0000-0000000000d1', 'link', 'bracket.stl', 'https://example.com/b', 'h1');
do $$ begin
  begin
    insert into public.print_files (print_part_id, kind, filename, url, model_hash) values ('70000000-0000-0000-0000-0000000000d1', 'link', 'bracket2.stl', 'https://example.com/b2', 'h2');
    assert false, 'a second generated file for one part must fail';
  exception when unique_violation then null; end;
end $$;

-- deleting the design keeps the part (and its files) but unlinks it; deleting the project detaches other designs
delete from public.designs where id = '60000000-0000-0000-0000-0000000000d1';
do $$ begin
  assert (select count(*) from public.designs) = 0, 'design deleted';
  assert (select count(*) from public.print_parts where id = '70000000-0000-0000-0000-0000000000d1') = 1, 'the print part survives';
  assert (select design_id from public.print_parts where id = '70000000-0000-0000-0000-0000000000d1') is null, 'the part is unlinked';
  assert (select count(*) from public.print_files where print_part_id = '70000000-0000-0000-0000-0000000000d1') = 1, 'its file survives';
end $$;
insert into public.designs (id, name, project_id) values ('60000000-0000-0000-0000-0000000000d3', 'Attached', '10000000-0000-0000-0000-0000000000d1');
reset role;
delete from public.projects where id = '10000000-0000-0000-0000-0000000000d1';
do $$ begin
  assert (select count(*) from public.designs where id = '60000000-0000-0000-0000-0000000000d3') = 1, 'a design outlives the project it was attached to';
  assert (select project_id from public.designs where id = '60000000-0000-0000-0000-0000000000d3') is null, 'and is detached';
end $$;

-- the migration can be run again without error or data loss
\i supabase/migrations/0005_designs.sql
do $$ begin assert (select count(*) from public.designs) = 2, 'rerun keeps rows'; end $$;
\echo 'designs tests passed'
