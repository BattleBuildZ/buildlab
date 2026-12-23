-- Rollback for 0019. Removes Boards ONLY. Projects, files, inventory and everything else are untouched.
-- Board contents are deleted by this. Files uploaded to boards stay in storage (private bucket) until you delete them there.
drop function if exists public.board_duplicate(uuid, text);
drop function if exists public.board_save(uuid, jsonb, uuid[], jsonb);
drop table if exists public.board_projects;
drop table if exists public.board_items;
drop table if exists public.boards;
drop function if exists public.boards_check_owner();
