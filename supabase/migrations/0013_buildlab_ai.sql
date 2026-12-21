-- 0013: BuildLab AI Build Assistant (Milestone 1.5). Settings, conversations tied to a project and optionally a build step,
-- messages, usage and spending, and reviewed proposals. Additive and safe to run more than once. Requires 0012.
-- No existing row is changed. Core BuildLab never reads these tables, so everything works with AI off or this migration absent.
-- The assistant can only create proposals. A person applies one by pressing a button, and every apply is a new revision or an undoable import.
-- Rollback: supabase/rollbacks/0013_buildlab_ai_down.sql

-- ---------------------------------------------------------------- settings
create table if not exists public.ai_settings (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  provider text not null default 'anthropic' check (provider in ('anthropic','openai','mock')),
  model text check (model is null or length(btrim(model)) between 1 and 100),
  default_level text not null default 'beginner' check (default_level in ('beginner','intermediate','advanced')),
  monthly_limit_cents integer not null default 500 check (monthly_limit_cents between 0 and 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_ai_settings (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- conversations and messages
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  step_id uuid references public.build_steps(id) on delete set null,   -- null: about the whole project
  title text not null default 'New conversation' check (length(btrim(title)) between 1 and 160),
  mode text not null default 'ask' check (mode in ('ask','suggest','apply')),
  level text not null default 'beginner' check (level in ('beginner','intermediate','advanced')),
  provider text not null check (provider in ('anthropic','openai','mock')),
  model text not null check (length(model) between 1 and 100),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_project_idx on public.ai_conversations (project_id, step_id, updated_at desc) where archived_at is null;

-- Spend survives deleting a project or conversation: those links are set null, never cascaded.
create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  provider text not null check (provider in ('anthropic','openai','mock')),
  model text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),      -- millionths of a US dollar, an estimate from the price table
  status text not null check (status in ('ok','error','blocked')),
  error text check (error is null or length(error) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_owner_month_idx on public.ai_usage (owner_id, created_at);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (length(content) between 1 and 60000),
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 40000),  -- what the assistant was shown, for transparency
  usage_id uuid references public.ai_usage(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_conv_idx on public.ai_messages (conversation_id, created_at);

-- ---------------------------------------------------------------- proposals: the only way the assistant changes anything
create table if not exists public.ai_proposals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  message_id uuid references public.ai_messages(id) on delete set null,
  step_id uuid references public.build_steps(id) on delete set null,
  kind text not null check (kind in ('step_content','new_steps')),
  title text not null check (length(btrim(title)) between 1 and 200),
  summary text check (summary is null or length(summary) <= 2000),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 200000),
  base_revision integer check (base_revision is null or base_revision >= 1),   -- the step revision the proposal was written against
  status text not null default 'draft' check (status in ('draft','applied','rejected','undone','stale')),
  applied_revision integer,                                                       -- step_content: the revision created by applying
  import_batch_id uuid references public.import_batches(id) on delete set null,   -- new_steps: applied through the import engine, so undo is the import undo
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  decided_at timestamptz,
  check (kind <> 'step_content' or (step_id is not null and base_revision is not null))
);
create index if not exists ai_proposals_conv_idx on public.ai_proposals (conversation_id, created_at);

-- An 'ai' import source, so applied proposals appear in the import log and can use the same undo.
alter table public.import_batches drop constraint if exists import_batches_source_kind_check;
alter table public.import_batches add constraint import_batches_source_kind_check check (source_kind in ('paste','markdown','json','template','ai'));

-- ---------------------------------------------------------------- integrity
create or replace function public.ai_check_refs() returns trigger language plpgsql as $$
declare j jsonb := to_jsonb(new); pj uuid; x uuid;
begin
  if new.project_id is not null and not exists (select 1 from public.projects p where p.id = new.project_id and p.owner_id = (j->>'owner_id')::uuid) then
    raise exception 'That project does not belong to you.' using errcode = '42501';
  end if;
  x := nullif(j->>'step_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.build_steps where id = x;
    if pj is distinct from new.project_id then raise exception 'That step belongs to another project.' using errcode = '23514'; end if;
  end if;
  x := nullif(j->>'conversation_id', '')::uuid;
  if x is not null and new.project_id is not null then
    select project_id into pj from public.ai_conversations where id = x;
    if pj is distinct from new.project_id then raise exception 'That conversation belongs to another project.' using errcode = '23514'; end if;
  end if;
  x := nullif(j->>'import_batch_id', '')::uuid;
  if x is not null then
    select project_id into pj from public.import_batches where id = x;
    if pj is distinct from new.project_id then raise exception 'That import belongs to another project.' using errcode = '23514'; end if;
  end if;
  return new;
end $$;

-- A proposal's content never changes after it is written, and its status only moves forward.
create or replace function public.ai_proposal_guard() returns trigger language plpgsql as $$
begin
  if new.payload is distinct from old.payload or new.kind is distinct from old.kind or new.title is distinct from old.title
     or new.project_id is distinct from old.project_id or new.conversation_id is distinct from old.conversation_id
     or new.base_revision is distinct from old.base_revision or new.step_id is distinct from old.step_id then
    raise exception 'A proposal cannot be edited. Ask for a new one.' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'draft' and new.status in ('applied','rejected','stale'))
    or (old.status = 'applied' and new.status = 'undone')) then
    raise exception 'A % proposal cannot become %.', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;

-- Applying needs the conversation to be in Apply mode: Ask and Suggest can never change a project.
create or replace function public.ai_proposal_mode_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'applied' and old.status is distinct from 'applied' then
    if not exists (select 1 from public.ai_conversations c where c.id = new.conversation_id and c.mode = 'apply') then
      raise exception 'This conversation is not in Apply mode, so nothing can be applied.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create or replace function public.ai_month_spend_micros() returns bigint language sql stable as $$
  select coalesce(sum(cost_micros), 0)::bigint from public.ai_usage
  where owner_id = auth.uid() and status = 'ok' and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
$$;

do $$
declare t text;
begin
  foreach t in array array['ai_settings','project_ai_settings','ai_conversations','ai_usage','ai_messages','ai_proposals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select using (owner_id = auth.uid())', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert with check (owner_id = auth.uid())', t || '_insert', t);
    -- usage and messages are a record: never edited. Everything else can be updated by its owner.
    if t not in ('ai_usage','ai_messages') then
      execute format('drop policy if exists %I on public.%I', t || '_update', t);
      execute format('create policy %I on public.%I for update using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t || '_update', t);
    end if;
    -- conversations can be deleted (their messages and proposals go with them). Usage is kept.
    if t in ('ai_conversations','project_ai_settings') then
      execute format('drop policy if exists %I on public.%I', t || '_delete', t);
      execute format('create policy %I on public.%I for delete using (owner_id = auth.uid())', t || '_delete', t);
    end if;
  end loop;
  foreach t in array array['project_ai_settings','ai_conversations','ai_usage','ai_messages','ai_proposals'] loop
    execute format('drop trigger if exists %I_refs on public.%I', t, t);
    execute format('create trigger %I_refs before insert or update on public.%I for each row execute function public.ai_check_refs()', t, t);
  end loop;
  foreach t in array array['ai_settings','project_ai_settings','ai_conversations'] loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

drop trigger if exists ai_proposals_guard on public.ai_proposals;
create trigger ai_proposals_guard before update on public.ai_proposals for each row execute function public.ai_proposal_guard();
drop trigger if exists ai_proposals_mode_guard on public.ai_proposals;
create trigger ai_proposals_mode_guard before update on public.ai_proposals for each row execute function public.ai_proposal_mode_guard();
