-- READ ONLY. Run this first (Supabase SQL editor). It changes nothing.
-- Shows how many rows the cleanup (0014_cleanup_legacy.sql) would delete, and lists every table in the public
-- schema so you can spot anything that is not part of BuildLab.

-- A. Rows in the tables that 0014 drops (a missing table shows as "not present").
select t.name as legacy_table,
       case when to_regclass('public.' || t.name) is null then 'not present'
            else (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t.name), false, true, '')))[1]::text end as rows
from (values ('project_modules'), ('module_items'), ('module_measurements'), ('bom_parts'), ('bom_allocations'),
             ('review_items'), ('firmware_configs'), ('firmware_versions'), ('project_models'), ('import_runs')) as t(name)
order by 1;

-- B. Columns 0014 drops (only the ones that exist on your database are listed).
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and ((table_name in ('build_steps', 'print_parts', 'gpio_assignments') and column_name = 'module_id')
    or (table_name = 'cut_list_items' and column_name in ('model_key', 'model_piece_ids', 'model_synced'))
    or (table_name = 'print_parts' and column_name in ('model_key', 'model_piece_ids', 'model_synced', 'model_note'))
    or (table_name in ('build_phases', 'build_steps') and column_name = 'draft_key')
    or (table_name in ('build_phases', 'build_steps', 'print_parts', 'cut_list_items', 'gpio_assignments') and column_name in ('import_key', 'import_hash')))
order by 1, 2;

-- C. Build steps that link to the removed parts list or model (these links are removed).
select count(*) as step_links_removed
from public.step_blocks
where resource_id in (select id from public.resources where ref_table in ('bom_parts', 'project_models'));

-- D. Everything else in the public schema, with row counts, so you can see what is kept (and anything unfamiliar).
select c.relname as table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text as rows
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by 1;
