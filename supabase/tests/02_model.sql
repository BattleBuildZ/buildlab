-- Behavioural tests for migration 0004 (3D model + link columns). Run after 0001-0004 and 01_behavior.sql on the stubbed scratch DB.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'd@example.com');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000c1', 'Model project');
insert into public.assemblies (id, project_id, name, fabrication_type)
  values ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', 'Wood parts', 'woodworking');

-- one model per project, owner stamped, revision starts at 1
insert into public.project_models (project_id) values ('10000000-0000-0000-0000-0000000000c1');
do $$ begin
  assert (select revision from public.project_models) = 1, 'revision starts at 1';
  assert (select owner_id from public.project_models) = '00000000-0000-0000-0000-0000000000c1', 'owner stamped from auth.uid()';
  assert (select jsonb_array_length(doc->'pieces') from public.project_models) = 0, 'default empty model';
end $$;
do $$ begin
  begin insert into public.project_models (project_id) values ('10000000-0000-0000-0000-0000000000c1'); assert false, 'second model for one project must fail';
  exception when unique_violation then null; end;
end $$;
do $$ begin
  begin update public.project_models set doc = '[]'::jsonb; assert false, 'a non-object document must be refused';
  exception when check_violation then null; end;
end $$;

-- cut list rows from the model: stable key unique per project, NULL keys unlimited, piece ids default empty
insert into public.cut_list_items (id, project_id, assembly_id, name, quantity, model_key, model_piece_ids)
  values ('30000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-0000000000c1', 'Shelf board', 3, 'k1', '{a,b,c}');
insert into public.cut_list_items (project_id, assembly_id, name, quantity) values ('10000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-0000000000c1', 'Manual one', 1);
insert into public.cut_list_items (project_id, assembly_id, name, quantity) values ('10000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-0000000000c1', 'Manual two', 1);
do $$ begin
  assert (select count(*) from public.cut_units where cut_list_item_id = '30000000-0000-0000-0000-0000000000c1') = 3, 'one completion tile per physical piece';
  assert (select model_piece_ids from public.cut_list_items where name = 'Manual one') = '{}', 'manual rows keep empty piece ids';
  begin
    insert into public.cut_list_items (project_id, assembly_id, name, quantity, model_key) values ('10000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-0000000000c1', 'Dup', 1, 'k1');
    assert false, 'duplicate model_key must fail';
  exception when unique_violation then null; end;
end $$;

-- print parts and generated files: at most one generated file per part
insert into public.print_parts (id, project_id, name, quantity, model_key) values ('40000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', 'Bracket', 2, 'p1');
insert into public.print_files (print_part_id, kind, filename, url) values ('40000000-0000-0000-0000-0000000000c1', 'link', 'manual-1.stl', 'https://example.com/1');
insert into public.print_files (print_part_id, kind, filename, url) values ('40000000-0000-0000-0000-0000000000c1', 'link', 'manual-2.stl', 'https://example.com/2');
insert into public.print_files (print_part_id, kind, filename, url, model_hash) values ('40000000-0000-0000-0000-0000000000c1', 'link', 'gen.stl', 'https://example.com/g', 'abc');
do $$ begin
  begin
    insert into public.print_files (print_part_id, kind, filename, url, model_hash) values ('40000000-0000-0000-0000-0000000000c1', 'link', 'gen2.stl', 'https://example.com/g2', 'def');
    assert false, 'a second generated file for one part must fail';
  exception when unique_violation then null; end;
  assert (select count(*) from public.print_files) = 3, 'manual files are unlimited';
end $$;

-- draft keys: a key is only ever added once per project
insert into public.build_phases (id, project_id, name, draft_key) values ('50000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', 'Cut', 'cut');
insert into public.build_steps (project_id, phase_id, title, draft_key) values ('10000000-0000-0000-0000-0000000000c1', '50000000-0000-0000-0000-0000000000c1', 'Cut boards', 'cut:k1');
insert into public.build_steps (project_id, phase_id, title) values ('10000000-0000-0000-0000-0000000000c1', '50000000-0000-0000-0000-0000000000c1', 'My step');
insert into public.build_steps (project_id, phase_id, title) values ('10000000-0000-0000-0000-0000000000c1', '50000000-0000-0000-0000-0000000000c1', 'My other step');
do $$ begin
  begin insert into public.build_steps (project_id, phase_id, title, draft_key) values ('10000000-0000-0000-0000-0000000000c1', '50000000-0000-0000-0000-0000000000c1', 'Again', 'cut:k1'); assert false, 'duplicate draft step key must fail';
  exception when unique_violation then null; end;
  begin insert into public.build_phases (project_id, name, draft_key) values ('10000000-0000-0000-0000-0000000000c1', 'Cut again', 'cut'); assert false, 'duplicate draft phase key must fail';
  exception when unique_violation then null; end;
end $$;

-- another account sees nothing and can change nothing
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
do $$ begin
  assert (select count(*) from public.project_models) = 0, 'other account cannot read the model';
  begin insert into public.project_models (project_id) values ('10000000-0000-0000-0000-0000000000c1'); assert false, 'other account cannot add a model to someone else''s project';
  exception when insufficient_privilege or unique_violation then null; end;
end $$;
update public.project_models set doc = '{"schema":1,"pieces":[]}';
delete from public.project_models;
do $$ begin
  assert (select count(*) from public.cut_list_items) = 0, 'other account cannot read linked cut rows';
end $$;

-- owner still has it, and deleting the project removes the model
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin assert (select count(*) from public.project_models) = 1, 'owner model untouched by the other account'; end $$;
update public.project_models set doc = '{"schema":1,"pieces":[{"id":"a"}]}', revision = revision + 1;
do $$ begin assert (select revision from public.project_models) = 2, 'revision bump stored'; end $$;
reset role;
delete from public.projects where id = '10000000-0000-0000-0000-0000000000c1';
do $$ begin assert (select count(*) from public.project_models) = 0, 'model removed with its project'; end $$;
select 'model behaviour tests passed' as result;
