-- Behavioural tests for migration 0006 (a design's Wood parts on a project's cut list). Run after 0001-0006 and 03_designs.sql.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'g@example.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'h@example.com');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000e1', 'Cabinet');
insert into public.assemblies (id, project_id, name, fabrication_type) values ('20000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e1', 'Wood parts', 'woodworking');
insert into public.designs (id, name, project_id) values ('60000000-0000-0000-0000-0000000000e1', 'Panels', '10000000-0000-0000-0000-0000000000e1');

-- a design row carries its design, its body and what the design last wrote
insert into public.cut_list_items (id, project_id, assembly_id, name, quantity, design_id, design_body_id, design_synced)
  values ('30000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e1', 'Board 1', 2,
          '60000000-0000-0000-0000-0000000000e1', 'b1', '{"name":"Board 1","quantity":2,"dims":{"length":560}}'::jsonb);
do $$ begin
  assert (select design_body_id from public.cut_list_items) = 'b1', 'the body is recorded';
  assert (select design_synced->>'name' from public.cut_list_items) = 'Board 1', 'what the design wrote is recorded';
  -- the cut units trigger still counts units for a design row
  assert (select count(*) from public.cut_units where cut_list_item_id = '30000000-0000-0000-0000-0000000000e1') = 2, 'one unit per quantity';
  -- the same body cannot make a second row in the same project, so a repeated or concurrent send cannot duplicate
  begin
    insert into public.cut_list_items (project_id, assembly_id, name, design_id, design_body_id)
      values ('10000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e1', 'Board 1 again', '60000000-0000-0000-0000-0000000000e1', 'b1');
    assert false, 'a duplicate design row must be refused';
  exception when unique_violation then null; end;
  -- ordinary cut list rows are unaffected: any number may have no design
  insert into public.cut_list_items (project_id, assembly_id, name) values ('10000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e1', 'Hand made');
  insert into public.cut_list_items (project_id, assembly_id, name) values ('10000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e1', 'Hand made 2');
end $$;

-- another person cannot see or change the row
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
do $$ begin
  assert (select count(*) from public.cut_list_items) = 0, 'not visible to another user';
  update public.cut_list_items set name = 'hijacked';
  assert (select count(*) from public.cut_list_items where name = 'hijacked') = 0, 'not changeable by another user';
end $$;

-- deleting the design keeps the cut list row and unlinks it
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
delete from public.designs where id = '60000000-0000-0000-0000-0000000000e1';
do $$ begin
  assert (select count(*) from public.cut_list_items where id = '30000000-0000-0000-0000-0000000000e1') = 1, 'the cut list row survives';
  assert (select design_id from public.cut_list_items where id = '30000000-0000-0000-0000-0000000000e1') is null, 'and is unlinked';
end $$;

-- the migration can be run again without error or data loss
reset role;
\i supabase/migrations/0006_design_cut_list.sql
do $$ begin assert (select count(*) from public.cut_list_items where project_id = '10000000-0000-0000-0000-0000000000e1') = 3, 'rerun keeps rows'; end $$;
\echo 'design cut list tests passed'
