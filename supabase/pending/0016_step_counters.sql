-- 0016: counters on build steps ("print 6 black grids": tap + as each one is done).
-- Additive and safe to run once: it only widens the allowed kinds on step_checks from check/reading to check/reading/count.
-- Nothing is changed, moved or deleted. A counter keeps its target in min_value and its progress in step_results.readings,
-- so the existing step completion rule (the reading must reach min_value) already stops a step until the count is reached.
do $$
declare cname text;
begin
  select conname into cname from pg_constraint
   where conrelid = 'public.step_checks'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%reading%';
  if cname is not null then execute format('alter table public.step_checks drop constraint %I', cname); end if;
  alter table public.step_checks add constraint step_checks_kind_check check (kind in ('check', 'reading', 'count'));
end $$;
