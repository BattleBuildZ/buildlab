-- 0020: AI workspace. Lets the assistant's proposals be a screen PREVIEW (and, in a later step, a CODE change), not only step text.
-- ADDITIVE and safe to run more than once. It only widens one check on ai_proposals. No rows are changed, moved or deleted.
-- Until it is run, everything works as before and the assistant simply cannot offer a preview.
do $$
declare c text;
begin
  -- The old check was created without a name, so it is found by what it says.
  for c in select conname from pg_constraint
           where conrelid = 'public.ai_proposals'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%new_steps%' and pg_get_constraintdef(oid) like '%kind%'
  loop execute format('alter table public.ai_proposals drop constraint %I', c); end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.ai_proposals'::regclass and conname = 'ai_proposals_kind_check') then
    alter table public.ai_proposals add constraint ai_proposals_kind_check check (kind in ('step_content','new_steps','preview','code_change'));
  end if;
end $$;
