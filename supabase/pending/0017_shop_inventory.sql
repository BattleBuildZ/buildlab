-- 0017: shop-wide inventory (hardware, resin, filament, finishes, abrasives, electronics parts, other).
-- Wood is not copied: the Inventory page reads the stock you already entered in the cut optimizer (material_stock).
-- ADDITIVE and safe to run once. It creates new tables and functions only. It does not change, move or delete anything
-- that exists today. Nothing in BuildLab needs it to keep working: until it is run, the Inventory page shows a notice and
-- completing a step behaves exactly as before.

-- Items you keep in the shop and how many are on hand.
create table if not exists public.inventory_items (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category    text not null check (category in ('hardware','resin','filament','finishes','abrasives','electronics','other')),
  name        text not null check (length(btrim(name)) between 1 and 160),
  details     text check (details is null or length(details) <= 300),
  unit        text not null default 'pcs' check (length(btrim(unit)) between 1 and 20),
  quantity    numeric(14,3) not null default 0 check (quantity >= 0 and quantity <= 100000000),
  low_at      numeric(14,3) check (low_at is null or low_at >= 0),
  location    text check (location is null or length(location) <= 120),
  supplier    text check (supplier is null or length(supplier) <= 120),
  product_url text check (product_url is null or product_url ~* '^https?://'),
  notes       text check (notes is null or length(notes) <= 2000),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists inventory_items_owner_idx on public.inventory_items (owner_id, category, lower(name));

-- Every change to a count, kept as history (what was used, where, and when). Item OR wood stock, never both.
create table if not exists public.inventory_movements (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id        uuid references public.inventory_items (id) on delete cascade,
  stock_id       uuid references public.material_stock (id) on delete cascade,
  delta          numeric(14,3) not null check (delta <> 0),
  quantity_after numeric(14,3) not null,
  reason         text not null check (reason in ('start','use','add','count','step','step_undo')),
  note           text check (note is null or length(note) <= 500),
  project_id     uuid references public.projects (id) on delete set null,
  step_id        uuid references public.build_steps (id) on delete set null,
  run_id         uuid references public.build_runs (id) on delete set null,
  created_at     timestamptz not null default now(),
  check ((item_id is null) <> (stock_id is null))
);
create index if not exists inventory_movements_item_idx on public.inventory_movements (item_id, created_at desc);
create index if not exists inventory_movements_stock_idx on public.inventory_movements (stock_id, created_at desc);
create index if not exists inventory_movements_step_idx on public.inventory_movements (run_id, step_id);

-- "This step uses 6 x M6 bolt": taken from stock when the step is completed.
create table if not exists public.step_inventory (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  step_id    uuid not null references public.build_steps (id) on delete cascade,
  item_id    uuid references public.inventory_items (id) on delete cascade,
  stock_id   uuid references public.material_stock (id) on delete cascade,
  quantity   numeric(14,3) not null check (quantity > 0 and quantity <= 100000000),
  created_at timestamptz not null default now(),
  check ((item_id is null) <> (stock_id is null))
);
create unique index if not exists step_inventory_item_uq on public.step_inventory (step_id, item_id) where item_id is not null;
create unique index if not exists step_inventory_stock_uq on public.step_inventory (step_id, stock_id) where stock_id is not null;
create index if not exists step_inventory_project_idx on public.step_inventory (project_id);

-- Same guards the other build tables use: the project is yours and the step belongs to it.
drop trigger if exists step_inventory_project on public.step_inventory;
create trigger step_inventory_project before insert or update of project_id on public.step_inventory for each row execute function public.v2_check_project();
drop trigger if exists step_inventory_refs on public.step_inventory;
create trigger step_inventory_refs before insert or update on public.step_inventory for each row execute function public.v2_check_refs();
drop trigger if exists inventory_items_set_updated_at on public.inventory_items;
create trigger inventory_items_set_updated_at before update on public.inventory_items for each row execute function public.set_updated_at();

-- Row access: the owner only (the same rule as every other table). History cannot be edited or deleted by hand.
alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.step_inventory enable row level security;
do $$
declare t text;
begin
  foreach t in array array['inventory_items','step_inventory'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select using (owner_id = auth.uid())', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert with check (owner_id = auth.uid())', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete using (owner_id = auth.uid())', t || '_delete', t);
  end loop;
end $$;
drop policy if exists inventory_movements_select on public.inventory_movements;
create policy inventory_movements_select on public.inventory_movements for select using (owner_id = auth.uid());
drop policy if exists inventory_movements_insert on public.inventory_movements;
create policy inventory_movements_insert on public.inventory_movements for insert with check (owner_id = auth.uid());
grant select, insert, update, delete on public.inventory_items, public.step_inventory to authenticated;
grant select, insert on public.inventory_movements to authenticated;

-- Changes one count and writes the history row, in one step. Locks the row so two taps cannot both spend the same stock.
-- p_item is a shop item, p_stock is wood from the cut optimizer (counted in whole pieces). p_delta is negative to use.
-- With p_clamp the count stops at 0 instead of refusing (used when finishing a build step).
create or replace function public.inventory_adjust(
  p_item uuid, p_stock uuid, p_delta numeric, p_reason text, p_note text default null,
  p_project uuid default null, p_step uuid default null, p_run uuid default null, p_clamp boolean default false
) returns table (o_quantity_after numeric, o_applied numeric)
language plpgsql set search_path = public as $$
declare cur numeric; d numeric := p_delta; nq numeric;
begin
  if (p_item is null) = (p_stock is null) then raise exception 'Choose one item.' using errcode = '22023'; end if;
  if d is null or d = 0 then raise exception 'Enter an amount other than zero.' using errcode = '22023'; end if;
  if p_reason not in ('start','use','add','count','step','step_undo') then raise exception 'Unknown reason.' using errcode = '22023'; end if;
  if p_item is not null then
    select quantity into cur from public.inventory_items where id = p_item and owner_id = auth.uid() for update;
    if not found then raise exception 'That item no longer exists.' using errcode = 'P0002'; end if;
  else
    select quantity_available into cur from public.material_stock where id = p_stock and owner_id = auth.uid() for update;
    if not found then raise exception 'That wood no longer exists.' using errcode = 'P0002'; end if;
    if cur is null then raise exception 'Mark this wood as owned, with a quantity, in the cut optimizer first.' using errcode = '23514'; end if;
    if d <> trunc(d) then raise exception 'Wood is counted in whole pieces.' using errcode = '22023'; end if;
  end if;
  nq := cur + d;
  if nq < 0 then
    if not p_clamp then raise exception 'Only % in stock, so % cannot be used.', cur, -d using errcode = '23514'; end if;
    d := -cur; nq := 0;
    if d = 0 then return query select cur, 0::numeric; return; end if;
  end if;
  if p_item is not null then update public.inventory_items set quantity = nq where id = p_item;
  else update public.material_stock set quantity_available = nq::integer where id = p_stock; end if;
  insert into public.inventory_movements (item_id, stock_id, delta, quantity_after, reason, note, project_id, step_id, run_id)
  values (p_item, p_stock, d, nq, p_reason, p_note, p_project, p_step, p_run);
  return query select nq, d;
end $$;

-- Completing a step takes what the step lists. Safe to call twice (a run takes each item once). Never blocks the step:
-- a shortage takes what is left and says so; any other problem on one item is reported and the rest still go through.
create or replace function public.inventory_apply_step(p_run uuid, p_step uuid) returns jsonb
language plpgsql set search_path = public as $$
declare l record; r record; net numeric; out jsonb := '[]'::jsonb; pj uuid;
begin
  if not exists (select 1 from public.build_runs where id = p_run and owner_id = auth.uid()) then raise exception 'Unknown build.' using errcode = 'P0002'; end if;
  select project_id into pj from public.build_steps where id = p_step and owner_id = auth.uid();
  for l in
    select si.item_id, si.stock_id, si.quantity, coalesce(i.name, m.material) as nm
      from public.step_inventory si
      left join public.inventory_items i on i.id = si.item_id
      left join public.material_stock m on m.id = si.stock_id
     where si.step_id = p_step and si.owner_id = auth.uid()
  loop
    select coalesce(sum(delta), 0) into net from public.inventory_movements
     where run_id = p_run and step_id = p_step and reason in ('step','step_undo') and owner_id = auth.uid()
       and item_id is not distinct from l.item_id and stock_id is not distinct from l.stock_id;
    if net < 0 then continue; end if;
    begin
      select * into r from public.inventory_adjust(l.item_id, l.stock_id, -l.quantity, 'step', null, pj, p_step, p_run, true);
      out := out || jsonb_build_array(jsonb_build_object('name', l.nm, 'wanted', l.quantity, 'taken', -r.o_applied));
    exception when others then
      out := out || jsonb_build_array(jsonb_build_object('name', l.nm, 'wanted', l.quantity, 'taken', 0, 'error', sqlerrm));
    end;
  end loop;
  return out;
end $$;

-- Reopening a step puts back exactly what finishing it took.
create or replace function public.inventory_undo_step(p_run uuid, p_step uuid) returns integer
language plpgsql set search_path = public as $$
declare l record; n integer := 0; pj uuid;
begin
  select project_id into pj from public.build_steps where id = p_step and owner_id = auth.uid();
  for l in
    select item_id, stock_id, sum(delta) as net from public.inventory_movements
     where run_id = p_run and step_id = p_step and reason in ('step','step_undo') and owner_id = auth.uid()
     group by item_id, stock_id having sum(delta) < 0
  loop
    begin
      perform public.inventory_adjust(l.item_id, l.stock_id, -l.net, 'step_undo', null, pj, p_step, p_run, false);
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  return n;
end $$;

revoke all on function public.inventory_adjust(uuid, uuid, numeric, text, text, uuid, uuid, uuid, boolean) from public, anon;
revoke all on function public.inventory_apply_step(uuid, uuid) from public, anon;
revoke all on function public.inventory_undo_step(uuid, uuid) from public, anon;
grant execute on function public.inventory_adjust(uuid, uuid, numeric, text, text, uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.inventory_apply_step(uuid, uuid) to authenticated;
grant execute on function public.inventory_undo_step(uuid, uuid) to authenticated;
