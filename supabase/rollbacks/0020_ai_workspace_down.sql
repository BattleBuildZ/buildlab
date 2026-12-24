-- Rollback for 0020: puts the narrow check back.
-- Preview and code-change proposals are only drafts of generated text, so they are removed first (applied previews stay saved as code files).
delete from public.ai_proposals where kind in ('preview','code_change');
alter table public.ai_proposals drop constraint if exists ai_proposals_kind_check;
alter table public.ai_proposals add constraint ai_proposals_kind_check check (kind in ('step_content','new_steps'));
