-- Seeds legacy rows just before supabase/pending/0014_cleanup_legacy.sql runs, so 12_cleanup.sql can prove what is removed and what is kept.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'cleanup@example.com') on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000f1', 'Cleanup'), ('10000000-0000-0000-0000-0000000000f2', 'Cleanup other');
insert into public.build_phases (id, project_id, name, sort_order, completion_criteria) values
  ('11000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'Frame', 1, 'Square within 1 mm'),
  ('11000000-0000-0000-0000-0000000000f2', '10000000-0000-0000-0000-0000000000f1', 'Finish', 2, null),
  ('11000000-0000-0000-0000-0000000000f3', '10000000-0000-0000-0000-0000000000f2', 'Elsewhere', 1, null);
insert into public.build_phase_deps (project_id, phase_id, depends_on_phase_id) values ('10000000-0000-0000-0000-0000000000f1', '11000000-0000-0000-0000-0000000000f2', '11000000-0000-0000-0000-0000000000f1');
insert into public.hardware_items (project_id, name, quantity_required) values ('10000000-0000-0000-0000-0000000000f1', 'M6 bolt', 8);
insert into public.project_modules (id, project_id, key, name) values ('12000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'lift', 'Lift');
insert into public.bom_parts (id, project_id, name) values ('13000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'Stepper');
insert into public.build_steps (id, project_id, title, phase_id, module_id) values ('14000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'Mount the stepper', '11000000-0000-0000-0000-0000000000f1', '12000000-0000-0000-0000-0000000000f1');
insert into public.resources (id, project_id, kind, title, ref_table, ref_id) values ('15000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', 'part', 'Stepper', 'bom_parts', '13000000-0000-0000-0000-0000000000f1');
insert into public.resources (id, project_id, kind, title) values ('15000000-0000-0000-0000-0000000000f2', '10000000-0000-0000-0000-0000000000f1', 'code', 'Keep.ino');
insert into public.step_blocks (project_id, step_id, sort_key, type, text, resource_id) values
  ('10000000-0000-0000-0000-0000000000f1', '14000000-0000-0000-0000-0000000000f1', 'a', 'resource', '', '15000000-0000-0000-0000-0000000000f1'),
  ('10000000-0000-0000-0000-0000000000f1', '14000000-0000-0000-0000-0000000000f1', 'b', 'resource', '', '15000000-0000-0000-0000-0000000000f2'),
  ('10000000-0000-0000-0000-0000000000f1', '14000000-0000-0000-0000-0000000000f1', 'c', 'action', 'Tighten it', null);
insert into public.project_models (project_id) values ('10000000-0000-0000-0000-0000000000f1');
insert into public.import_runs (project_id, revision) values ('10000000-0000-0000-0000-0000000000f1', 'dust-selector-uno-v2');
