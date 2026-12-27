-- 0021: starting a project is a commitment.
-- An ACTIVE project (status 'in_progress') cannot be moved back to Planning, archived, or deleted. It leaves the active list
-- only when you mark it Completed. Starting (or reopening) a project is still limited to three active at a time, and that check
-- is atomic, so two phones or two browser windows cannot both take the last slot.
--
-- This REPLACES the function and trigger from 0018, so it is safe whether or not 0018 was run, and safe to run more than once.
-- It changes no data. Projects that are active today stay active, even if you have more than three. The only thing that changes is
-- which status moves are refused from now on.

create or replace function public.projects_active_limit() returns trigger
language plpgsql set search_path = public as $$
declare n integer;
begin
  -- Rule 1: an active project is committed until it is completed.
  if tg_op = 'UPDATE' and old.status = 'in_progress' and old.deleted_at is null then
    if new.deleted_at is not null then
      raise exception 'An active project cannot be deleted. Mark it completed first.' using errcode = '23514';
    elsif new.status = 'planning' then
      raise exception 'An active project cannot go back to Planning. Mark it completed when you are done.' using errcode = '23514';
    elsif new.status = 'archived' then
      raise exception 'An active project cannot be archived. Mark it completed first.' using errcode = '23514';
    end if;
    return new;  -- renaming, completing, or any other edit of an active project is fine
  end if;

  -- Rule 2: only three active projects at a time. Only a move INTO active is counted.
  if new.status <> 'in_progress' or new.deleted_at is not null then return new; end if;
  -- One lock per owner, held until this change commits, so two simultaneous Starts cannot both take the last slot.
  perform pg_advisory_xact_lock(hashtextextended('active_projects:' || new.owner_id::text, 0));
  select count(*) into n from public.projects
   where owner_id = new.owner_id and status = 'in_progress' and deleted_at is null and id <> new.id;
  if n >= 3 then
    raise exception 'You already have 3 active projects. Mark one completed to free a slot.' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists projects_active_limit on public.projects;
create trigger projects_active_limit before insert or update of status, deleted_at on public.projects
  for each row execute function public.projects_active_limit();

-- Optional, read-only check (changes nothing): owners who already have MORE than three active projects.
-- Nothing is moved automatically. Complete the extra ones yourself and the count comes back to three.
-- select owner_id, count(*) as active, string_agg(name, ', ' order by name) as projects
--   from public.projects where status = 'in_progress' and deleted_at is null
--  group by owner_id having count(*) > 3;
