"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BOARDS_SETUP } from "@/lib/boards";
import { createBuildProject } from "@/lib/actions/build";
import type { ActionResult } from "@/lib/result";
import { isMissing } from "@/lib/server/db";
import { createClient } from "@/lib/supabase/server";

const uuid = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
type Pg = { code?: string; message?: string } | null;
const pgFail = (e: NonNullable<Pg>) => fail(isMissing(e) || e.code === "PGRST202" || e.code === "42883" ? BOARDS_SETUP : e.message ?? "The change was not saved.");
const refresh = (boardId?: string, projectId?: string) => {
  revalidatePath("/boards");
  if (boardId) revalidatePath(`/boards/${boardId}`);
  revalidatePath("/", "layout");
  if (projectId) revalidatePath(`/projects/${projectId}`, "layout");
};

const nameField = z.string().trim().min(1, "Give the board a name.").max(120, "Keep the name under 120 characters.");
const descField = z.string().trim().max(2000, "Keep the description under 2000 characters.").optional().transform((v) => (v ? v : null));

export async function createBoard(input: unknown): Promise<ActionResult<{ id: string }>> {
  const p = z.object({ name: nameField, description: descField, projectId: uuid.optional() }).safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const b = await supabase.from("boards").insert({ name: p.data.name, description: p.data.description }).select("id");
  if (b.error) return pgFail(b.error);
  if ((b.data ?? []).length !== 1) return fail("The board was not saved.");
  const id = b.data![0].id as string;
  if (p.data.projectId) {
    const l = await supabase.from("board_projects").insert({ board_id: id, project_id: p.data.projectId }).select("board_id");
    if (l.error || (l.data ?? []).length !== 1) { await supabase.from("boards").delete().eq("id", id); return fail(l.error?.message ?? "The board could not be linked to that project."); }
  }
  refresh(id, p.data.projectId);
  return { ok: true, data: { id } };
}

export async function updateBoard(boardId: string, input: unknown): Promise<ActionResult> {
  const p = z.object({ name: nameField, description: descField }).safeParse(input);
  if (!uuid.safeParse(boardId).success || !p.success) return fail(p.success ? "Unknown board." : first(p.error));
  const supabase = await createClient();
  const r = await supabase.from("boards").update({ name: p.data.name, description: p.data.description }).eq("id", boardId).select("id");
  if (r.error) return pgFail(r.error);
  if ((r.data ?? []).length !== 1) return fail("That board no longer exists.");
  refresh(boardId);
  return { ok: true };
}

export async function duplicateBoard(boardId: string, name: string): Promise<ActionResult<{ id: string }>> {
  const n = nameField.safeParse(name);
  if (!uuid.safeParse(boardId).success || !n.success) return fail(n.success ? "Unknown board." : first(n.error));
  const supabase = await createClient();
  const r = await supabase.rpc("board_duplicate", { p_board: boardId, p_name: n.data });
  if (r.error) return pgFail(r.error);
  refresh();
  return { ok: true, data: { id: r.data as string } };
}

export async function setBoardArchived(boardId: string, archived: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(boardId).success) return fail("Unknown board.");
  const supabase = await createClient();
  const r = await supabase.from("boards").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", boardId).select("id");
  if (r.error) return pgFail(r.error);
  if ((r.data ?? []).length !== 1) return fail("That board no longer exists.");
  refresh(boardId);
  return { ok: true };
}

// Which projects a delete would affect. The confirmation names every one before anything is deleted.
export async function boardImpact(boardId: string): Promise<ActionResult<{ projects: { id: string; name: string }[]; items: number }>> {
  if (!uuid.safeParse(boardId).success) return fail("Unknown board.");
  const supabase = await createClient();
  const [l, c] = await Promise.all([
    supabase.from("board_projects").select("projects(id,name,deleted_at)").eq("board_id", boardId),
    supabase.from("board_items").select("id", { count: "exact", head: true }).eq("board_id", boardId),
  ]);
  if (l.error) return pgFail(l.error);
  const rows = (l.data ?? []) as unknown as { projects: { id: string; name: string; deleted_at: string | null } | null }[];
  return { ok: true, data: { projects: rows.flatMap((r) => (r.projects && !r.projects.deleted_at ? [{ id: r.projects.id, name: r.projects.name }] : [])), items: c.count ?? 0 } };
}

// Deletes the board, what is on it and its links. Projects are never touched.
export async function deleteBoard(boardId: string): Promise<ActionResult> {
  if (!uuid.safeParse(boardId).success) return fail("Unknown board.");
  const supabase = await createClient();
  const files = await supabase.from("board_items").select("data").eq("board_id", boardId).in("kind", ["image", "file"]);
  const paths = [...new Set((files.data ?? []).map((r) => (r.data as { path?: string }).path).filter((p): p is string => !!p))];
  const r = await supabase.from("boards").delete().eq("id", boardId).select("id");
  if (r.error) return pgFail(r.error);
  if ((r.data ?? []).length !== 1) return fail("That board no longer exists.");
  // Stored pictures and files go too, unless a duplicate of this board still uses them (duplicates share files).
  if (paths.length) {
    const still = await supabase.from("board_items").select("data->>path").in("data->>path", paths);
    const keep = new Set(((still.data ?? []) as unknown as { path: string }[]).map((x) => x.path));
    const gone = paths.filter((p) => !keep.has(p));
    if (!still.error && gone.length) await supabase.storage.from("project-files").remove(gone);
  }
  refresh();
  return { ok: true };
}

export async function linkBoard(boardId: string, projectId: string): Promise<ActionResult> {
  if (!uuid.safeParse(boardId).success || !uuid.safeParse(projectId).success) return fail("Unknown board or project.");
  const supabase = await createClient();
  const r = await supabase.from("board_projects").upsert({ board_id: boardId, project_id: projectId }, { onConflict: "board_id,project_id", ignoreDuplicates: true }).select("board_id");
  if (r.error) return pgFail(r.error);
  refresh(boardId, projectId);
  return { ok: true };
}

// Unlinking removes the link only. The board and everything on it stay.
export async function unlinkBoard(boardId: string, projectId: string): Promise<ActionResult> {
  if (!uuid.safeParse(boardId).success || !uuid.safeParse(projectId).success) return fail("Unknown board or project.");
  const supabase = await createClient();
  const r = await supabase.from("board_projects").delete().eq("board_id", boardId).eq("project_id", projectId).select("board_id");
  if (r.error) return pgFail(r.error);
  refresh(boardId, projectId);
  return { ok: true };
}

// A new project that points at the original board. Nothing on the board is copied.
export async function createProjectFromBoard(boardId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const p = z.object({ name: nameField, stage: z.enum(["backlog", "active"]).default("backlog") }).safeParse(input);
  if (!uuid.safeParse(boardId).success || !p.success) return fail(p.success ? "Unknown board." : first(p.error));
  const supabase = await createClient();
  const b = await supabase.from("boards").select("id").eq("id", boardId).maybeSingle();
  if (b.error) return pgFail(b.error);
  if (!b.data) return fail("That board no longer exists.");
  const made = await createBuildProject({ name: p.data.name, stage: p.data.stage, start: "blank", presets: [] });
  if (!made.ok || !made.data) return fail(made.ok ? "The project was not saved." : made.error);
  const l = await supabase.from("board_projects").insert({ board_id: boardId, project_id: made.data.id }).select("board_id");
  if (l.error || (l.data ?? []).length !== 1) {
    // Do not leave a half-made project behind.
    await supabase.from("projects").delete().eq("id", made.data.id);
    return fail(l.error?.message ?? "The project could not be linked to the board.");
  }
  refresh(boardId, made.data.id);
  return { ok: true, data: { id: made.data.id } };
}
