-- Rollback for 0018: removes the three-active-project check. No data is touched.
drop trigger if exists projects_active_limit on public.projects;
drop function if exists public.projects_active_limit();
