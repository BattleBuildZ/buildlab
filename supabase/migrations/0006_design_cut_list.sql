-- 0006: send a design's Wood parts to a project's cut list.
-- Additive only: four new nullable columns on cut_list_items and one partial unique index. Nothing existing changes.
-- These columns are separate from model_key (used by the project Workbench) so the two tools never touch each other's rows.
-- design_synced is what the design last wrote, so a later send never overwrites a name, material, quantity or size you
-- edited by hand. Deleting a design keeps the cut list rows. Safe to run more than once.

alter table public.cut_list_items
  add column if not exists design_id uuid references public.designs(id) on delete set null,
  add column if not exists design_body_id text,
  add column if not exists design_synced jsonb,
  add column if not exists design_note text;

-- One cut list row per design body in a project, so a repeated or concurrent send can never make two.
create unique index if not exists cut_list_items_design_body_uq
  on public.cut_list_items (project_id, design_id, design_body_id) where design_id is not null;
