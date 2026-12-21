-- 0015 (OPTIONAL): Delete all project and test data.   ** DESTRUCTIVE: NOT APPLIED **
--
-- You said existing project and test data is disposable. This file empties it so BuildLab starts clean. It is
-- separate from 0014 so you can approve them one at a time. Skip it if you would rather keep what is there.
-- Take a backup first. Deleted rows cannot be brought back.
--
-- Deletes:  every project and everything that belongs to it (build steps and phases, runs and results, notes,
--           hardware lists, cut lists and optimizer plans, print parts, GPIO wiring, electronics project records,
--           assistant conversations, project settings), because they are removed together with the project.
-- Keeps:    accounts and sign-in (auth), your assistant settings, 3D designs (they are detached from any project, not
--           deleted), the component inventory and storage locations, test procedures and test runs, and the
--           storage buckets. Uploaded files stay in storage; empty a bucket from the Supabase dashboard
--           (Storage) if you want them gone too.
--
-- To also remove the test bench data, or the component inventory, uncomment the lines marked OPTIONAL below.

begin;

delete from public.projects;

-- OPTIONAL: test procedures, runs and readings.
-- delete from public.test_runs;
-- delete from public.test_procedures;

-- OPTIONAL: the component inventory (components, stock movements, files, storage locations).
-- delete from public.electronic_components;
-- delete from public.component_storage_locations;

commit;
