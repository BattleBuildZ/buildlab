-- Rollback for 0022. Puts the memory table away. The wider proposal-kind check is left as it is (it is harmless).
-- WARNING: this deletes every memory item. Run it only if you are sure.
drop table if exists public.project_memory;
drop function if exists public.project_memory_check();
