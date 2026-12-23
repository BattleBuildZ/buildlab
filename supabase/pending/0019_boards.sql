-- 0019: Boards (ideas and inspiration canvases), kept apart from projects and from the Library.
-- ADDITIVE and safe to run more than once. New tables and functions only: nothing that exists today is changed, moved or deleted.
-- Until it is run, the Boards page shows a notice and the rest of BuildLab behaves exactly as before.
--   boards          a board: name, description, where the canvas was last left (zoom and position), archived or not
--   board_items     what is on the canvas: notes, images, links, videos, products, files, checklists, groups
--   board_projects  which projects a board is linked to (many boards per project, many projects per board)
-- Deleting a project NEVER deletes a board (only the link row goes). Deleting a board deletes its items and links, nothing else.

create table if not exists public.boards (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 2000),
  viewport    jsonb not null default '{"x":0,"y":0,"zoom":1}'::jsonb check (jsonb_typeof(viewport) = 'object'),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists boards_owner_idx on public.boards (owner_id, archived_at, updated_at desc);

create table if not exists public.board_items (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  board_id   uuid not null references public.boards (id) on delete cascade,
  kind       text not null check (kind in ('text','image','link','video','product','file','checklist','group')),
  x          numeric(12,2) not null default 0 check (x between -1000000 and 1000000),
  y          numeric(12,2) not null default 0 check (y between -1000000 and 1000000),
  w          numeric(10,2) not null default 240 check (w between 20 and 20000),
  h          numeric(10,2) not null default 160 check (h between 20 and 20000),
  z          integer not null default 0,
  parent_id  uuid,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 30000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, board_id),
  -- A group member must be on the same board. Deleting a group keeps its members (they just leave the group).
  foreign key (parent_id, board_id) references public.board_items (id, board_id) on delete set null (parent_id) deferrable initially deferred,
  check (parent_id is null or parent_id <> id)
);
create index if not exists board_items_board_idx on public.board_items (board_id, z);

create table if not exists public.board_projects (
  board_id   uuid not null references public.boards (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (board_id, project_id)
);
create index if not exists board_projects_project_idx on public.board_projects (project_id);

-- Both ends of a link, and every item, must belong to you.
create or replace function public.boards_check_owner() returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.boards b where b.id = new.board_id and b.owner_id = new.owner_id) then
    raise exception 'That board does not belong to you.' using errcode = '42501';
  end if;
  if tg_table_name = 'board_projects' then
    if not exists (select 1 from public.projects p where p.id = (to_jsonb(new)->>'project_id')::uuid and p.owner_id = new.owner_id) then
      raise exception 'That project does not belong to you.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists board_items_owner on public.board_items;
create trigger board_items_owner before insert or update of board_id on public.board_items for each row execute function public.boards_check_owner();
drop trigger if exists board_projects_owner on public.board_projects;
create trigger board_projects_owner before insert or update on public.board_projects for each row execute function public.boards_check_owner();
drop trigger if exists boards_set_updated_at on public.boards;
create trigger boards_set_updated_at before update on public.boards for each row execute function public.set_updated_at();
drop trigger if exists board_items_set_updated_at on public.board_items;
create trigger board_items_set_updated_at before update on public.board_items for each row execute function public.set_updated_at();

-- Row access: the owner only (the same rule as every other table).
alter table public.boards enable row level security;
alter table public.board_items enable row level security;
alter table public.board_projects enable row level security;
do $$
declare t text;
begin
  foreach t in array array['boards','board_items','board_projects'] loop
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
grant select, insert, update, delete on public.boards, public.board_items, public.board_projects to authenticated;

-- Autosave in one step: add or change items, remove items, remember the zoom and position. All of it or none of it.
-- p_items is a json list of {id, kind, x, y, w, h, z, parent_id, data}. Only items on THIS board can be changed.
create or replace function public.board_save(p_board uuid, p_items jsonb default '[]', p_delete uuid[] default '{}', p_viewport jsonb default null)
returns integer language plpgsql set search_path = public as $$
declare it jsonb; n integer := 0;
begin
  if not exists (select 1 from public.boards where id = p_board and owner_id = auth.uid()) then
    raise exception 'That board no longer exists.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then raise exception 'Nothing to save.' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 500 then raise exception 'Too many changes at once.' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    insert into public.board_items (id, board_id, kind, x, y, w, h, z, parent_id, data)
    values ((it->>'id')::uuid, p_board, it->>'kind', (it->>'x')::numeric, (it->>'y')::numeric, (it->>'w')::numeric, (it->>'h')::numeric,
            coalesce((it->>'z')::integer, 0), nullif(it->>'parent_id', '')::uuid, coalesce(it->'data', '{}'::jsonb))
    on conflict (id) do update set kind = excluded.kind, x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h, z = excluded.z,
      parent_id = excluded.parent_id, data = excluded.data
      where public.board_items.board_id = p_board and public.board_items.owner_id = auth.uid();
    n := n + 1;
  end loop;
  if coalesce(array_length(p_delete, 1), 0) > 0 then
    delete from public.board_items where board_id = p_board and id = any (p_delete);
  end if;
  update public.boards set viewport = coalesce(p_viewport, viewport), updated_at = now() where id = p_board;
  return n;
end $$;

-- A copy of a board and everything on it. Files are NOT copied: both boards point at the same stored files.
-- The copy starts unlinked from any project.
create or replace function public.board_duplicate(p_board uuid, p_name text) returns uuid
language plpgsql set search_path = public as $$
declare nb uuid;
begin
  if not exists (select 1 from public.boards where id = p_board and owner_id = auth.uid()) then
    raise exception 'That board no longer exists.' using errcode = 'P0002';
  end if;
  insert into public.boards (name, description, viewport) select left(btrim(p_name), 120), description, viewport from public.boards where id = p_board returning id into nb;
  with map as (select id as old_id, gen_random_uuid() as new_id from public.board_items where board_id = p_board)
  insert into public.board_items (id, board_id, kind, x, y, w, h, z, parent_id, data)
  select m.new_id, nb, i.kind, i.x, i.y, i.w, i.h, i.z, pm.new_id, i.data
    from public.board_items i join map m on m.old_id = i.id left join map pm on pm.old_id = i.parent_id
   where i.board_id = p_board;
  return nb;
end $$;
