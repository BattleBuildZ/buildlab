-- Behavioural tests for migration 0022 (project memory). Run after 0001-0013 and pending/0022. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'mem1@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'mem2@example.com')
on conflict do nothing;
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000a3');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000a1', 'Stool'), ('10000000-0000-0000-0000-0000000000a3', 'Shelf');

-- a decision, a measurement and a note can be saved; a measurement needs a size and the others must not have one
insert into public.project_memory (project_id, kind, title, detail) values ('10000000-0000-0000-0000-0000000000a1', 'decision', 'Use 18 mm birch ply', 'Strong enough for a toddler');
insert into public.project_memory (project_id, kind, title, value_mm) values ('10000000-0000-0000-0000-0000000000a1', 'measurement', 'Seat height', 300);
insert into public.project_memory (project_id, kind, title) values ('10000000-0000-0000-0000-0000000000a1', 'note', 'Must be safe for a toddler');
do $$ begin
  assert (select count(*) from public.project_memory) = 3, 'three items saved';
  assert (select source from public.project_memory where kind = 'decision') = 'manual', 'items you add are marked manual';
  begin insert into public.project_memory (project_id, kind, title) values ('10000000-0000-0000-0000-0000000000a1', 'measurement', 'No size'); assert false, 'a measurement without a size was accepted';
  exception when check_violation then null; end;
  begin insert into public.project_memory (project_id, kind, title, value_mm) values ('10000000-0000-0000-0000-0000000000a1', 'decision', 'Has size', 5); assert false, 'a decision with a size was accepted';
  exception when check_violation then null; end;
  begin insert into public.project_memory (project_id, kind, title, value_mm) values ('10000000-0000-0000-0000-0000000000a1', 'measurement', 'Zero', 0); assert false, 'a zero size was accepted';
  exception when check_violation then null; end;
  begin insert into public.project_memory (project_id, kind, title) values ('10000000-0000-0000-0000-0000000000a1', 'idea', 'x'); assert false, 'an unknown kind was accepted';
  exception when check_violation then null; end;
  begin insert into public.project_memory (project_id, kind, title) values ('10000000-0000-0000-0000-0000000000a1', 'note', '   '); assert false, 'a blank title was accepted';
  exception when check_violation then null; end;
end $$;

-- inches are converted to millimetres exactly (25.4 mm per inch) by the app; the table keeps three decimals
insert into public.project_memory (project_id, kind, title, value_mm) values ('10000000-0000-0000-0000-0000000000a1', 'measurement', 'Leg width', 25.4 * 1.5);
do $$ begin assert (select value_mm from public.project_memory where title = 'Leg width') = 38.100, '1.5 in is 38.1 mm'; end $$;

-- putting an item away keeps it
do $$ declare n integer; begin
  update public.project_memory set archived_at = now() where title = 'Must be safe for a toddler'; get diagnostics n = row_count; assert n = 1, 'an item can be put away';
  assert (select count(*) from public.project_memory where title = 'Must be safe for a toddler') = 1, 'a put-away item is kept';
  delete from public.project_memory where title = 'Seat height'; get diagnostics n = row_count; assert n = 0, 'items cannot be deleted from the app';
end $$;

-- another person cannot see, use or write into this project's memory
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
do $$ declare n integer; begin
  assert (select count(*) from public.project_memory) = 0, 'memory is private to its owner';
  begin insert into public.project_memory (project_id, kind, title) values ('10000000-0000-0000-0000-0000000000a1', 'note', 'Not mine'); assert false, 'wrote into another person''s project';
  exception when sqlstate '42501' then null; end;
  update public.project_memory set title = 'Hijacked'; get diagnostics n = row_count; assert n = 0, 'cannot edit another person''s items';
end $$;

-- a proposal can be of the new kind, and an item can only point at a proposal of its own project
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.ai_conversations (id, project_id, provider, model, mode) values ('a1000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', 'mock', 'mock-1', 'apply');
insert into public.ai_proposals (id, project_id, conversation_id, kind, title, payload) values ('a3000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-0000000000a1', 'memory_items', 'Seat', '{"kind":"memory_items"}');
insert into public.project_memory (project_id, kind, title, source, proposal_id) values ('10000000-0000-0000-0000-0000000000a1', 'decision', 'From the assistant', 'assistant', 'a3000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select count(*) from public.project_memory where proposal_id = 'a3000000-0000-0000-0000-0000000000a1') = 1, 'an item can come from a proposal';
  begin insert into public.project_memory (project_id, kind, title, proposal_id) values ('10000000-0000-0000-0000-0000000000a3', 'decision', 'Wrong project', 'a3000000-0000-0000-0000-0000000000a1'); assert false, 'a proposal from another project was accepted';
  exception when sqlstate '23514' then null; end;
  begin insert into public.ai_proposals (project_id, conversation_id, kind, title, payload) values ('10000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-0000000000a1', 'bogus', 'x', '{}'); assert false, 'an unknown proposal kind was accepted';
  exception when check_violation then null; end;
end $$;

-- deleting the project takes its memory with it
reset role;
delete from public.projects where id = '10000000-0000-0000-0000-0000000000a1';
do $$ begin assert (select count(*) from public.project_memory) = 0, 'memory goes with its project'; end $$;
select 'project memory: ok' as result;
