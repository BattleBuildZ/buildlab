-- Behavioural tests for migration 0013 (AI Build Assistant). Run after 0001-0013. Safe to run twice.
\set ON_ERROR_STOP on
set client_min_messages = warning;
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'ai1@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'ai2@example.com')
on conflict do nothing;
delete from public.ai_usage where owner_id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
delete from public.ai_settings where owner_id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
delete from public.projects where id in ('10000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f2', '10000000-0000-0000-0000-0000000000f3');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
insert into public.projects (id, name) values ('10000000-0000-0000-0000-0000000000f1', 'Stool'), ('10000000-0000-0000-0000-0000000000f3', 'Second');
insert into public.build_steps (id, project_id, title, sort_order) values
  ('f1000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000f1', 'Cut', 1),
  ('f1000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-0000000000f3', 'Other project step', 1);

-- settings default to off, with a spending limit
insert into public.ai_settings (provider) values ('anthropic');
do $$ begin
  assert (select enabled = false and monthly_limit_cents = 500 and default_level = 'beginner' from public.ai_settings), 'AI is off by default with a $5 limit';
end $$;
do $$ begin
  begin insert into public.ai_settings (owner_id, provider) values (auth.uid(), 'bogus'); assert false, 'bad provider accepted';
  exception when check_violation or unique_violation then null; end;
end $$;

-- a conversation belongs to a project and may point at a step of the same project
insert into public.ai_conversations (id, project_id, step_id, provider, model, mode) values
  ('a1000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000f1', 'f1000000-0000-0000-0000-000000000001', 'mock', 'mock-1', 'ask');
do $$ begin
  begin
    insert into public.ai_conversations (project_id, step_id, provider, model) values ('10000000-0000-0000-0000-0000000000f1', 'f1000000-0000-0000-0000-000000000003', 'mock', 'mock-1');
    assert false, 'a step from another project was accepted';
  exception when sqlstate '23514' then null; end;
end $$;

-- messages are a record: they can be written and read, not edited or deleted
insert into public.ai_messages (id, project_id, conversation_id, role, content) values
  ('a2000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'user', 'How long should the legs be?');
do $$ declare n integer; begin
  update public.ai_messages set content = 'changed' where id = 'a2000000-0000-0000-0000-000000000001'; get diagnostics n = row_count; assert n = 0, 'messages cannot be edited';
  delete from public.ai_messages where id = 'a2000000-0000-0000-0000-000000000001'; get diagnostics n = row_count; assert n = 0, 'messages cannot be deleted one by one';
  begin insert into public.ai_messages (project_id, conversation_id, role, content) values ('10000000-0000-0000-0000-0000000000f3', 'a1000000-0000-0000-0000-000000000001', 'user', 'x'); assert false, 'message in wrong project';
  exception when sqlstate '23514' then null; end;
  begin insert into public.ai_messages (project_id, conversation_id, role, content) values ('10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'system', 'x'); assert false, 'only user and assistant messages';
  exception when check_violation then null; end;
end $$;

-- usage and spending: only successful calls count, and the record outlives the project and conversation
insert into public.ai_usage (id, project_id, conversation_id, provider, model, input_tokens, output_tokens, cost_micros, status) values
  ('a3000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'mock', 'mock-1', 1000, 500, 12000, 'ok'),
  ('a3000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'mock', 'mock-1', 0, 0, 0, 'error'),
  ('a3000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'mock', 'mock-1', 10, 10, 5000, 'ok');
do $$ declare n integer; begin
  assert public.ai_month_spend_micros() = 17000, 'month spend sums ok calls only';
  update public.ai_usage set cost_micros = 0 where id = 'a3000000-0000-0000-0000-000000000001'; get diagnostics n = row_count; assert n = 0, 'usage cannot be edited to hide spend';
  delete from public.ai_usage where id = 'a3000000-0000-0000-0000-000000000001'; get diagnostics n = row_count; assert n = 0, 'usage cannot be deleted';
end $$;

-- proposals: content fixed, status moves forward only, Apply needs Apply mode
insert into public.ai_proposals (id, project_id, conversation_id, step_id, kind, title, payload, base_revision) values
  ('a4000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'step_content', 'Clearer cutting step', '{"blocks":[]}', 1);
do $$ begin
  begin insert into public.ai_proposals (project_id, conversation_id, kind, title, payload) values ('10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'step_content', 'No step', '{}'); assert false, 'step_content needs a step and revision';
  exception when check_violation then null; end;
  begin update public.ai_proposals set payload = '{"blocks":[1]}' where id = 'a4000000-0000-0000-0000-000000000001'; assert false, 'payload edited';
  exception when sqlstate '23514' then null; end;
  begin update public.ai_proposals set status = 'applied', applied_at = now() where id = 'a4000000-0000-0000-0000-000000000001'; assert false, 'applied in Ask mode';
  exception when sqlstate '23514' then null; end;
  assert (select status from public.ai_proposals where id = 'a4000000-0000-0000-0000-000000000001') = 'draft', 'still a draft';
  update public.ai_conversations set mode = 'suggest' where id = 'a1000000-0000-0000-0000-000000000001';
  begin update public.ai_proposals set status = 'applied' where id = 'a4000000-0000-0000-0000-000000000001'; assert false, 'applied in Suggest mode';
  exception when sqlstate '23514' then null; end;
  update public.ai_conversations set mode = 'apply' where id = 'a1000000-0000-0000-0000-000000000001';
  update public.ai_proposals set status = 'applied', applied_at = now(), applied_revision = 2 where id = 'a4000000-0000-0000-0000-000000000001';
  begin update public.ai_proposals set status = 'draft' where id = 'a4000000-0000-0000-0000-000000000001'; assert false, 'went back to draft';
  exception when sqlstate '23514' then null; end;
  update public.ai_proposals set status = 'undone' where id = 'a4000000-0000-0000-0000-000000000001';
  begin update public.ai_proposals set status = 'applied' where id = 'a4000000-0000-0000-0000-000000000001'; assert false, 'undone proposal applied again';
  exception when sqlstate '23514' then null; end;
end $$;
-- a rejected proposal can never be applied
insert into public.ai_proposals (id, project_id, conversation_id, kind, title, payload) values ('a4000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000f1', 'a1000000-0000-0000-0000-000000000001', 'new_steps', 'More steps', '{"steps":[]}');
update public.ai_proposals set status = 'rejected', decided_at = now() where id = 'a4000000-0000-0000-0000-000000000002';
do $$ begin
  begin update public.ai_proposals set status = 'applied' where id = 'a4000000-0000-0000-0000-000000000002'; assert false, 'rejected proposal applied';
  exception when sqlstate '23514' then null; end;
  -- the import log accepts an AI source
  insert into public.import_batches (project_id, source_key, source_kind, source_text, source_digest) values ('10000000-0000-0000-0000-0000000000f1', 'ai-test', 'ai', 'x', 'd');
end $$;

-- another account sees nothing and cannot write into this project
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$ begin
  assert (select count(*) from public.ai_conversations) = 0 and (select count(*) from public.ai_messages) = 0 and (select count(*) from public.ai_usage) = 0
     and (select count(*) from public.ai_proposals) = 0 and (select count(*) from public.ai_settings) = 0, 'a second account sees no AI data';
  assert public.ai_month_spend_micros() = 0, 'and has its own spend';
  begin insert into public.ai_conversations (project_id, provider, model) values ('10000000-0000-0000-0000-0000000000f1', 'mock', 'm'); assert false, 'wrote into someone else''s project';
  exception when sqlstate '42501' then null; end;
end $$;

-- deleting a project removes its conversations but keeps the spend record
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
delete from public.projects where id = '10000000-0000-0000-0000-0000000000f1';
do $$ begin
  assert (select count(*) from public.ai_conversations) = 0 and (select count(*) from public.ai_messages) = 0 and (select count(*) from public.ai_proposals) = 0, 'conversations go with the project';
  assert public.ai_month_spend_micros() = 17000, 'spend is kept';
  assert (select count(*) from public.ai_usage where project_id is null and conversation_id is null) = 3, 'usage rows are detached, not deleted';
end $$;
reset role;
delete from public.ai_usage where owner_id = '00000000-0000-0000-0000-0000000000f1';
delete from public.projects where id = '10000000-0000-0000-0000-0000000000f3';
delete from public.ai_settings where owner_id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
