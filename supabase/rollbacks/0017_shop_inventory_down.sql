-- Undoes 0017_shop_inventory.sql. Deletes the shop inventory, its history and the step links. Wood stock is untouched
-- (its counts stay as they are now).
drop function if exists public.inventory_undo_step(uuid, uuid);
drop function if exists public.inventory_apply_step(uuid, uuid);
drop function if exists public.inventory_adjust(uuid, uuid, numeric, text, text, uuid, uuid, uuid, boolean);
drop table if exists public.step_inventory;
drop table if exists public.inventory_movements;
drop table if exists public.inventory_items;
