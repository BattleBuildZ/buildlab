-- 0009: Cut List & Material Optimizer, phase 1 (linear lumber). Additive only. Safe to run more than once.
-- Reuses cut_list_items for the required parts (no second parts table). Adds stock materials with pricing, per-project
-- optimizer settings, saved optimization runs (with the input they were made from) and the purchasing list.
-- Dimensions follow the cut list rule: a value is typed in mm or in inches and stored as typed; nothing here converts one
-- into the other in the database. The optimizer converts inside its own calculation only.
-- Prices are plain numbers in one currency. Currency is not tracked.

create table if not exists public.material_stock (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  material text not null check (length(btrim(material)) between 1 and 160),   -- matches the cut list's Material text
  kind text not null default 'linear' check (kind in ('linear','sheet','hardwood')),
  supplier text check (supplier is null or length(supplier) <= 120),
  product_url text check (product_url is null or product_url ~* '^https?://'),
  thickness_mm numeric(10,3) check (thickness_mm is null or thickness_mm >= 0),
  thickness_in numeric(10,4) check (thickness_in is null or thickness_in >= 0),
  width_mm numeric(10,3) check (width_mm is null or width_mm >= 0),
  width_in numeric(10,4) check (width_in is null or width_in >= 0),
  length_mm numeric(12,3) check (length_mm is null or length_mm >= 0),
  length_in numeric(12,4) check (length_in is null or length_in >= 0),
  quantity_available integer check (quantity_available is null or quantity_available between 0 and 100000),  -- null = as many as you can buy
  pricing_method text not null default 'piece' check (pricing_method in ('piece','board_foot','linear_foot','linear_inch','sheet','square_foot','package','lot','cubic_meter')),
  unit_price numeric(12,4) check (unit_price is null or unit_price >= 0),     -- null = price not known yet
  package_qty integer check (package_qty is null or package_qty between 1 and 100000),
  min_purchase integer check (min_purchase is null or min_purchase between 1 and 100000),
  shipping_cost numeric(12,2) check (shipping_cost is null or shipping_cost >= 0),
  tax_percent numeric(6,3) check (tax_percent is null or tax_percent between 0 and 100),
  discount_percent numeric(6,3) check (discount_percent is null or discount_percent between 0 and 100),
  billing_thickness_mm numeric(10,3) check (billing_thickness_mm is null or billing_thickness_mm >= 0),   -- when a supplier bills board feet on a nominal thickness
  billing_thickness_in numeric(10,4) check (billing_thickness_in is null or billing_thickness_in >= 0),
  owned boolean not null default false,
  condition text check (condition is null or length(condition) <= 200),
  location text check (location is null or length(location) <= 120),
  notes text check (notes is null or length(notes) <= 2000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not owned or quantity_available is not null),
  check (pricing_method <> 'package' or package_qty is not null)
);
create index if not exists material_stock_owner_idx on public.material_stock (owner_id, lower(material));

create table if not exists public.cut_optimizer_settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null unique references public.projects(id) on delete cascade,
  objective text not null default 'cost' check (objective in ('cost','waste','boards','cuts','inventory','balanced')),
  kerf_mm numeric(8,3) not null default 3.175 check (kerf_mm between 0 and 50),          -- 1/8 in, an editable starting value
  end_trim_mm numeric(8,3) not null default 0 check (end_trim_mm between 0 and 500),     -- removed from each end of every stock piece
  min_offcut_mm numeric(10,3) not null default 0 check (min_offcut_mm >= 0),
  prefer_owned boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cut_optimizer_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  mode text not null default 'linear' check (mode in ('linear','sheet','hardwood')),
  objective text not null,
  settings jsonb not null,
  input_snapshot jsonb not null,           -- the parts, stock and prices this run was made from, so it can be reproduced
  input_hash text not null,
  result jsonb not null,
  proof text not null default 'heuristic' check (proof in ('heuristic','board_count_minimum')),
  status text not null default 'draft' check (status in ('draft','approved','superseded')),
  progress jsonb not null default '{}'::jsonb,    -- cutting steps ticked off: { "stepKey": true }
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (pg_column_size(result) <= 3000000 and pg_column_size(input_snapshot) <= 3000000 and pg_column_size(progress) <= 200000)
);
create index if not exists cut_optimizer_runs_project_idx on public.cut_optimizer_runs (project_id, created_at desc);
create unique index if not exists cut_optimizer_runs_one_approved on public.cut_optimizer_runs (project_id) where status = 'approved';

create table if not exists public.cut_purchases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  run_id uuid not null references public.cut_optimizer_runs(id) on delete cascade,
  stock_id uuid references public.material_stock(id) on delete set null,
  material text not null,
  supplier text,
  product_url text,
  stock_label text not null,              -- the stock size as planned, written out
  qty_needed integer not null check (qty_needed >= 0),
  qty_purchase integer not null check (qty_purchase >= 0),
  pricing_method text not null,
  owned boolean not null default false,
  est_material numeric(12,2),             -- the estimate is kept as planned; only the actual_* fields change later
  est_discount numeric(12,2),
  est_shipping numeric(12,2),
  est_tax numeric(12,2),
  est_total numeric(12,2),
  status text not null default 'needed' check (status in ('needed','owned','ordered','received','cancelled')),
  actual_total numeric(12,2) check (actual_total is null or actual_total >= 0),
  actual_note text check (actual_note is null or length(actual_note) <= 500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cut_purchases_run_idx on public.cut_purchases (run_id, sort_order);

alter table public.hardware_items add column if not exists unit_price numeric(12,4) check (unit_price is null or unit_price >= 0);

do $$
declare t text;
begin
  foreach t in array array['material_stock','cut_optimizer_settings','cut_optimizer_runs','cut_purchases'] loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select using (owner_id = auth.uid())', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('create policy %I_delete on public.%I for delete using (owner_id = auth.uid())', t, t);
  end loop;
end $$;

drop policy if exists material_stock_insert on public.material_stock;
create policy material_stock_insert on public.material_stock for insert with check (owner_id = auth.uid());
drop policy if exists material_stock_update on public.material_stock;
create policy material_stock_update on public.material_stock for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists cut_optimizer_settings_insert on public.cut_optimizer_settings;
create policy cut_optimizer_settings_insert on public.cut_optimizer_settings for insert
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
drop policy if exists cut_optimizer_settings_update on public.cut_optimizer_settings;
create policy cut_optimizer_settings_update on public.cut_optimizer_settings for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

drop policy if exists cut_optimizer_runs_insert on public.cut_optimizer_runs;
create policy cut_optimizer_runs_insert on public.cut_optimizer_runs for insert
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
drop policy if exists cut_optimizer_runs_update on public.cut_optimizer_runs;
create policy cut_optimizer_runs_update on public.cut_optimizer_runs for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

-- purchases: the run must belong to the same project, and any stock must be the owner's
drop policy if exists cut_purchases_insert on public.cut_purchases;
create policy cut_purchases_insert on public.cut_purchases for insert
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.cut_optimizer_runs r where r.id = run_id and r.project_id = cut_purchases.project_id and r.owner_id = auth.uid())
    and (stock_id is null or exists (select 1 from public.material_stock s where s.id = stock_id and s.owner_id = auth.uid()))
  );
drop policy if exists cut_purchases_update on public.cut_purchases;
create policy cut_purchases_update on public.cut_purchases for update using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.cut_optimizer_runs r where r.id = run_id and r.project_id = cut_purchases.project_id and r.owner_id = auth.uid())
    and (stock_id is null or exists (select 1 from public.material_stock s where s.id = stock_id and s.owner_id = auth.uid()))
  );
