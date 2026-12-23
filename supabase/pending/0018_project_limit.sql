-- 0018: at most three active projects at a time.
-- "Active" means projects.status = 'in_progress'. New projects are 'planning' (shown as Backlog), finished ones are 'completed'.
-- ADDITIVE and safe to run more than once. It adds one function and one trigger. It does not change, move or delete any data,
-- and it does not change any project that exists today, even if you already have more than three active ones.
-- The rule is only checked when a project is MOVED INTO active: starting a Backlog project, re-opening a completed one,
-- creating one as active, or restoring a deleted one that was active.

create or replace function public.projects_active_limit() returns trigger
language plpgsql set search_path = public as $$
declare n integer;
begin
  if new.status <> 'in_progress' or new.deleted_at is not null then return new; end if;
  -- Only a move INTO active counts. Editing the name of an active project must never be refused.
  if tg_op = 'UPDATE' and old.status = 'in_progress' and old.deleted_at is null then return new; end if;
  -- One lock per owner, held until this change commits, so two people tapping Start at once cannot both take the last slot.
  perform pg_advisory_xact_lock(hashtextextended('active_projects:' || new.owner_id::text, 0));
  select count(*) into n from public.projects
   where owner_id = new.owner_id and status = 'in_progress' and deleted_at is null and id <> new.id;
  if n >= 3 then
    raise exception 'You already have 3 active projects. Finish one or move one to Backlog first.' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists projects_active_limit on public.projects;
create trigger projects_active_limit before insert or update of status, deleted_at on public.projects
  for each row execute function public.projects_active_limit();
