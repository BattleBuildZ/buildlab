-- Behavioural tests for migration 0009 (Cut List & Material Optimizer). Run after 0001-0009. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'm@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'n@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000b2');
delete from public.material_stock where owner_id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000b1', 'Cabin framing');
insert into public.material_stock (id, material, supplier, thickness_in, width_in, length_in, pricing_method, unit_price) values
  ('b1000000-0000-0000-0000-0000000000b1', '2x4 pine', 'Local yard', 1.5, 3.5, 96, 'piece', 4.50);
insert into public.material_stock (id, material, length_mm, pricing_method, unit_price, package_qty) values
  ('b1000000-0000-0000-0000-0000000000b2', '2x4 pine', 2438.4, 'package', 40, 10);
do $$ begin
  -- a package needs a package quantity; owned stock needs a count; negative prices and bad links are refused
  begin insert into public.material_stock (material, pricing_method, unit_price) values ('x', 'package', 5); assert false, 'package without quantity refused'; exception when check_violation then null; end;
  begin insert into public.material_stock (material, owned) values ('x', true); assert false, 'owned without a count refused'; exception when check_violation then null; end;
  begin insert into public.material_stock (material, unit_price) values ('x', -1); assert false, 'negative price refused'; exception when check_violation then null; end;
  begin insert into public.material_stock (material, pricing_method) values ('x', 'barter'); assert false, 'unknown pricing method refused'; exception when check_violation then null; end;
  begin insert into public.material_stock (material, product_url) values ('x', 'javascript:alert(1)'); assert false, 'non-http link refused'; exception when check_violation then null; end;
  begin insert into public.material_stock (material, tax_percent) values ('x', 120); assert false, 'tax over 100 refused'; exception when check_violation then null; end;
  begin insert into public.material_stock (material) values ('   '); assert false, 'blank material refused'; exception when check_violation then null; end;
  -- mm and in are stored as typed, independently
  assert (select thickness_mm is null and thickness_in = 1.5 from public.material_stock where id = 'b1000000-0000-0000-0000-0000000000b1'), 'dimensions stored as typed';
end $$;

insert into public.cut_optimizer_settings (project_id) values ('10000000-0000-0000-0000-0000000000b1');
do $$ begin
  assert (select kerf_mm from public.cut_optimizer_settings) = 3.175, 'default kerf is 1/8 in (3.175 mm)';
  assert (select objective from public.cut_optimizer_settings) = 'cost', 'default objective is lowest cost';
  begin insert into public.cut_optimizer_settings (project_id) values ('10000000-0000-0000-0000-0000000000b1'); assert false, 'one settings row per project'; exception when unique_violation then null; end;
  begin update public.cut_optimizer_settings set kerf_mm = 80; assert false, 'absurd kerf refused'; exception when check_violation then null; end;
end $$;

insert into public.cut_optimizer_runs (id, project_id, name, objective, settings, input_snapshot, input_hash, result) values
  ('c1000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000b1', 'Run 1', 'cost', '{}'::jsonb, '{"parts":[]}'::jsonb, 'h1', '{"solutions":[]}'::jsonb);
update public.cut_optimizer_runs set status = 'approved', approved_at = now() where id = 'c1000000-0000-0000-0000-0000000000b1';
insert into public.cut_optimizer_runs (id, project_id, name, objective, settings, input_snapshot, input_hash, result) values
  ('c1000000-0000-0000-0000-0000000000b2', '10000000-0000-0000-0000-0000000000b1', 'Run 2', 'cost', '{}'::jsonb, '{}'::jsonb, 'h2', '{}'::jsonb);
do $$ begin
  begin update public.cut_optimizer_runs set status = 'approved' where id = 'c1000000-0000-0000-0000-0000000000b2'; assert false, 'only one approved plan per project'; exception when unique_violation then null; end;
  begin update public.cut_optimizer_runs set status = 'maybe' where id = 'c1000000-0000-0000-0000-0000000000b2'; assert false, 'unknown status refused'; exception when check_violation then null; end;
end $$;

insert into public.cut_purchases (id, project_id, run_id, stock_id, material, stock_label, qty_needed, qty_purchase, pricing_method, est_material, est_total) values
  ('d1000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000b1', 'c1000000-0000-0000-0000-0000000000b1', 'b1000000-0000-0000-0000-0000000000b1', '2x4 pine', '1.5 × 3.5 × 96 in', 3, 3, 'piece', 13.5, 13.5);
do $$ begin
  begin update public.cut_purchases set status = 'lost'; assert false, 'unknown purchase status refused'; exception when check_violation then null; end;
  begin update public.cut_purchases set actual_total = -2; assert false, 'negative actual refused'; exception when check_violation then null; end;
  update public.cut_purchases set status = 'ordered', actual_total = 14.25;
  assert (select est_total from public.cut_purchases) = 13.5, 'the estimate is untouched by recording the actual';
end $$;

-- deleting stock keeps the purchase line; deleting the run removes its lines
delete from public.material_stock where id = 'b1000000-0000-0000-0000-0000000000b1';
do $$ begin
  assert (select stock_id is null from public.cut_purchases where id = 'd1000000-0000-0000-0000-0000000000b1'), 'purchase line survives its stock being deleted';
end $$;

-- another user sees nothing and cannot attach their data to this project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$ begin
  assert (select count(*) from public.material_stock) = 0 and (select count(*) from public.cut_optimizer_runs) = 0 and (select count(*) from public.cut_purchases) = 0 and (select count(*) from public.cut_optimizer_settings) = 0, 'other users see nothing';
  begin insert into public.cut_optimizer_runs (project_id, name, objective, settings, input_snapshot, input_hash, result) values ('10000000-0000-0000-0000-0000000000b1', 'x', 'cost', '{}', '{}', 'h', '{}'); assert false, 'cannot add a run to another user''s project'; exception when insufficient_privilege then null; end;
  begin insert into public.cut_optimizer_settings (project_id) values ('10000000-0000-0000-0000-0000000000b1'); assert false, 'cannot add settings to another user''s project'; exception when insufficient_privilege then null; end;
  begin insert into public.cut_purchases (project_id, run_id, material, stock_label, qty_needed, qty_purchase, pricing_method) values ('10000000-0000-0000-0000-0000000000b1', 'c1000000-0000-0000-0000-0000000000b1', 'x', 'x', 1, 1, 'piece'); assert false, 'cannot add a purchase to another user''s run'; exception when insufficient_privilege then null; end;
  update public.material_stock set unit_price = 0;
  delete from public.cut_optimizer_runs;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  assert (select count(*) from public.cut_optimizer_runs) = 2, 'other users cannot delete or change my runs';
  assert (select unit_price from public.material_stock where id = 'b1000000-0000-0000-0000-0000000000b2') = 40, 'other users cannot change my stock';
end $$;

-- hardware gets an optional price
insert into public.hardware_items (project_id, name, quantity_required, unit_price) values ('10000000-0000-0000-0000-0000000000b1', 'Joist hanger', 12, 1.35);
do $$ begin
  begin insert into public.hardware_items (project_id, name, unit_price) values ('10000000-0000-0000-0000-0000000000b1', 'x', -1); assert false, 'negative hardware price refused'; exception when check_violation then null; end;
end $$;

-- deleting the project removes everything made for it
reset role;
delete from public.projects where id = '10000000-0000-0000-0000-0000000000b1';
do $$ begin
  assert (select count(*) from public.cut_optimizer_runs where project_id = '10000000-0000-0000-0000-0000000000b1') = 0 and (select count(*) from public.cut_purchases where project_id = '10000000-0000-0000-0000-0000000000b1') = 0, 'project delete cascades';
end $$;
delete from public.material_stock where owner_id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
select 'cut optimizer tests ok';
