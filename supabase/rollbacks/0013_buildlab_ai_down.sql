-- Rollback for 0013. Removes AI settings, conversations, messages, usage and proposals. Nothing in the build itself is touched:
-- steps, revisions and imports that came from applied proposals stay (they are ordinary V2 data). Take a backup first.
drop trigger if exists ai_proposals_mode_guard on public.ai_proposals;
drop trigger if exists ai_proposals_guard on public.ai_proposals;
drop table if exists public.ai_proposals, public.ai_messages, public.ai_usage, public.ai_conversations, public.project_ai_settings, public.ai_settings cascade;
drop function if exists public.ai_month_spend_micros(), public.ai_proposal_mode_guard(), public.ai_proposal_guard(), public.ai_check_refs() cascade;
update public.import_batches set source_kind = 'json' where source_kind = 'ai';
alter table public.import_batches drop constraint if exists import_batches_source_kind_check;
alter table public.import_batches add constraint import_batches_source_kind_check check (source_kind in ('paste','markdown','json','template'));
