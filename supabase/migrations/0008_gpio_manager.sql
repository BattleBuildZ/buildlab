-- 0008: GPIO Manager, phase 1. Boards used by an electronics project, GPIO configurations, pin assignments and pin test results.
-- Additive only. Nothing existing is dropped. Safe to run more than once.
-- The board library itself (verified pin definitions with source links) lives in the app code, so a board is referenced by
-- board_key. A custom board stores its own definition in custom_definition.
-- Test results are append-only: there is no update or delete policy, so history is never rewritten.

create table if not exists public.gpio_configurations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  status text not null default 'draft' check (status in ('draft','tested','deployed')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name)
);

create table if not exists public.electronics_project_boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  board_key text not null check (length(board_key) between 1 and 60),
  custom_definition jsonb,
  esphome_board text check (esphome_board is null or length(esphome_board) <= 80),
  reference_url text check (reference_url is null or reference_url ~* '^https?://'),
  inventory_component_id uuid references public.electronic_components(id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (custom_definition is null or (jsonb_typeof(custom_definition) = 'object' and pg_column_size(custom_definition) <= 60000))
);
create index if not exists electronics_project_boards_project_idx on public.electronics_project_boards (project_id, sort_order);

create table if not exists public.gpio_assignments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  configuration_id uuid not null references public.gpio_configurations(id) on delete cascade,
  board_id uuid not null references public.electronics_project_boards(id) on delete cascade,
  gpio integer check (gpio between 0 and 255),            -- null = a connection that is required but not given a pin yet
  header_pin text,
  project_component_id uuid references public.project_components(id),
  terminal text check (terminal is null or length(terminal) <= 80),
  signal_name text not null check (length(btrim(signal_name)) between 1 and 120),
  function text check (function is null or function in (
    'digital_input','digital_output','analog_input','analog_output','pwm_output','servo','stepper_step','stepper_dir',
    'motor_pwm','motor_dir','limit_switch','encoder','i2c_sda','i2c_scl','spi_mosi','spi_miso','spi_sck','spi_cs',
    'uart_tx','uart_rx','interrupt_input','touch_input','addressable_led','onewire','custom')),
  direction text check (direction is null or direction in ('input','output','bidirectional')),
  signal_type text check (signal_type is null or signal_type in ('digital','analog','pwm','bus','custom')),
  logic_voltage numeric(5,2) check (logic_voltage is null or logic_voltage between 0 and 60),
  pull text not null default 'none' check (pull in ('none','up','down')),
  inverted boolean not null default false,
  active_low boolean not null default false,
  boot_state text not null default 'unknown' check (boot_state in ('unknown','low','high','hi_z')),
  wire_color text check (wire_color is null or length(wire_color) <= 40),
  bus text check (bus is null or length(bus) <= 40),
  pwm_hz integer check (pwm_hz is null or pwm_hz between 1 and 1000000),
  adc_atten text check (adc_atten is null or length(adc_atten) <= 20),
  experiment_id uuid references public.project_experiments(id) on delete set null,
  is_draft boolean not null default false,
  acknowledged jsonb not null default '{}'::jsonb,        -- { "warning_code": "why this is acceptable" }
  status text not null default 'not_assigned' check (status in ('not_assigned','assigned','wired','ready_for_testing','passed','failed','retest_required')),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (gpio is not null or status = 'not_assigned'),
  check (gpio is null or status <> 'not_assigned'),
  check (gpio is null or function is not null),
  check (jsonb_typeof(acknowledged) = 'object' and pg_column_size(acknowledged) <= 20000)
);
create index if not exists gpio_assignments_project_idx on public.gpio_assignments (project_id, configuration_id);
create index if not exists gpio_assignments_board_gpio_idx on public.gpio_assignments (board_id, gpio);

create table if not exists public.gpio_test_results (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  assignment_id uuid references public.gpio_assignments(id) on delete set null,
  outcome text not null check (outcome in ('passed','failed')),
  tested_at timestamptz not null default now(),
  firmware_version text check (firmware_version is null or length(firmware_version) <= 80),
  expected_result text check (expected_result is null or length(expected_result) <= 2000),
  actual_result text check (actual_result is null or length(actual_result) <= 2000),
  measured_voltage numeric(6,3),
  measured_state text check (measured_state is null or length(measured_state) <= 80),
  notes text check (notes is null or length(notes) <= 2000),
  snapshot jsonb not null default '{}'::jsonb,            -- the board, pin, component and function as they were when tested
  created_at timestamptz not null default now()
);
create index if not exists gpio_test_results_assignment_idx on public.gpio_test_results (assignment_id, tested_at desc);

do $$
declare t text;
begin
  foreach t in array array['gpio_configurations','electronics_project_boards','gpio_assignments'] loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
  foreach t in array array['gpio_configurations','electronics_project_boards','gpio_assignments','gpio_test_results'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select using (owner_id = auth.uid())', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
  end loop;
  foreach t in array array['gpio_configurations','electronics_project_boards','gpio_assignments'] loop
    execute format('create policy %I_delete on public.%I for delete using (owner_id = auth.uid())', t, t);
  end loop;
end $$;

-- configurations and boards: owner, and the project must be the owner's
drop policy if exists gpio_configurations_insert on public.gpio_configurations;
create policy gpio_configurations_insert on public.gpio_configurations for insert
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
drop policy if exists gpio_configurations_update on public.gpio_configurations;
create policy gpio_configurations_update on public.gpio_configurations for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

drop policy if exists electronics_project_boards_insert on public.electronics_project_boards;
create policy electronics_project_boards_insert on public.electronics_project_boards for insert
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
drop policy if exists electronics_project_boards_update on public.electronics_project_boards;
create policy electronics_project_boards_update on public.electronics_project_boards for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

-- assignments: the board and configuration must belong to the same project, and any component or experiment must be the owner's
drop policy if exists gpio_assignments_insert on public.gpio_assignments;
create policy gpio_assignments_insert on public.gpio_assignments for insert
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.electronics_project_boards b where b.id = board_id and b.project_id = gpio_assignments.project_id)
    and exists (select 1 from public.gpio_configurations c where c.id = configuration_id and c.project_id = gpio_assignments.project_id)
    and (project_component_id is null or exists (select 1 from public.project_components pc where pc.id = project_component_id and pc.project_id = gpio_assignments.project_id))
    and (experiment_id is null or exists (select 1 from public.project_experiments e where e.id = experiment_id and e.project_id = gpio_assignments.project_id))
  );
drop policy if exists gpio_assignments_update on public.gpio_assignments;
create policy gpio_assignments_update on public.gpio_assignments for update using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.electronics_project_boards b where b.id = board_id and b.project_id = gpio_assignments.project_id)
    and exists (select 1 from public.gpio_configurations c where c.id = configuration_id and c.project_id = gpio_assignments.project_id)
    and (project_component_id is null or exists (select 1 from public.project_components pc where pc.id = project_component_id and pc.project_id = gpio_assignments.project_id))
    and (experiment_id is null or exists (select 1 from public.project_experiments e where e.id = experiment_id and e.project_id = gpio_assignments.project_id))
  );

-- test results: insert and read only
drop policy if exists gpio_test_results_insert on public.gpio_test_results;
create policy gpio_test_results_insert on public.gpio_test_results for insert
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid())
    and (assignment_id is null or exists (select 1 from public.gpio_assignments a where a.id = assignment_id and a.project_id = gpio_test_results.project_id))
  );

-- the GPIO tab appears on electronics projects, between Experiments and Completion criteria
alter table public.electronics_projects alter column enabled_tabs set default '{components,experiments,gpio,criteria}';
update public.electronics_projects set enabled_tabs = array_append(enabled_tabs, 'gpio') where not ('gpio' = any(enabled_tabs));
