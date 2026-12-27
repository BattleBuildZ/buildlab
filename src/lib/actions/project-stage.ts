"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACTION_STATUS, FULL_MESSAGE, MAX_ACTIVE, needsSlot, type StageAction } from "@/lib/projects";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

const input = z.object({ projectId: z.string().uuid("Unknown project."), action: z.enum(["start", "complete", "reopen"]) });
const ALLOWED_FROM: Record<StageAction, string[]> = { start: ["planning"], complete: ["in_progress"], reopen: ["completed"] };

// Start, complete or reopen a project. There is no way back to Planning once started. The database also refuses a fourth active project (0018/0021), so two
// quick taps in two windows cannot slip past the check made here. This check only exists to give a message that names the projects.
export async function setProjectStage(raw: unknown): Promise<ActionResult<{ status: string }>> {
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Unknown project." };
  const { projectId, action } = p.data;
  const supabase = await createClient();
  const cur = await supabase.from("projects").select("id,status").eq("id", projectId).is("deleted_at", null).maybeSingle();
  if (cur.error) return { ok: false, error: cur.error.message };
  if (!cur.data) return { ok: false, error: "That project no longer exists." };
  if (!ALLOWED_FROM[action].includes(cur.data.status)) return { ok: false, error: "That project is already somewhere else. Refresh the page." };

  if (needsSlot(action)) {
    const act = await supabase.from("projects").select("id,name").eq("status", "in_progress").is("deleted_at", null).neq("id", projectId);
    if (act.error) return { ok: false, error: act.error.message };
    if ((act.data ?? []).length >= MAX_ACTIVE) {
      return { ok: false, error: `${FULL_MESSAGE} Active now: ${(act.data ?? []).map((x) => x.name).join(", ")}.` };
    }
  }
  const status = ACTION_STATUS[action];
  const up = await supabase.from("projects").update({ status }).eq("id", projectId).eq("status", cur.data.status).is("deleted_at", null).select("id");
  if (up.error) return { ok: false, error: up.error.message };
  if ((up.data ?? []).length !== 1) return { ok: false, error: "That project changed while you were looking. Refresh the page." };
  revalidatePath("/", "layout");
  return { ok: true, data: { status } };
}

// Who holds the active slots right now. The Start Project confirmation shows this so the count is the server's, not a stale page's.
export async function getSlotInfo(): Promise<ActionResult<{ used: number; max: number; active: { id: string; name: string }[] }>> {
  const supabase = await createClient();
  const act = await supabase.from("projects").select("id,name").eq("status", "in_progress").is("deleted_at", null).order("updated_at", { ascending: false });
  if (act.error) return { ok: false, error: act.error.message };
  const active = (act.data ?? []).map((x) => ({ id: x.id as string, name: x.name as string }));
  return { ok: true, data: { used: active.length, max: MAX_ACTIVE, active } };
}
