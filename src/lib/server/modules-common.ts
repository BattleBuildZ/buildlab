import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/result";

// Shared by the module actions and the Smart Workbench creator. Not a "use server" file: it exports plain helpers.
export const SETUP = "Modules are not set up yet. Run migrations 0010 and 0011 in the Supabase SQL editor, then reload.";
export const uuid = z.string().uuid("Unknown item.");
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
export const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
type Err = { code?: string; message?: string };
export const isMissing = (e: Err | null | undefined) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || e.code === "PGRST204" || e.code === "PGRST202" || /Could not find the (table|column|function)|does not exist/i.test(e.message ?? "")));
export const bad = (e: Err, fallback = "The change was not saved.") => (isMissing(e) ? SETUP : e.message || fallback);
export const optionalUrl = z.string().trim().max(500).refine((v) => v === "" || /^https?:\/\//i.test(v), "A link must start with http:// or https://");

export function refreshModules(projectId: string) {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/modules`, "layout");
  revalidatePath(`/projects/${projectId}/hardware`);
  revalidatePath(`/projects/${projectId}/sequence`);
  revalidatePath(`/projects/${projectId}/review`);
  revalidatePath(`/electronics/projects/${projectId}`);
  revalidatePath("/v2/projects/[id]", "layout"); // the 2.0 Build tab shows phase criteria, dependencies and module links
}

// A write must change exactly the rows it was meant to. This turns the read-back into an ActionResult.
export function done(res: { data: unknown[] | null; error: Err | null }, projectId: string, gone: string, count = 1): ActionResult {
  if (res.error) return fail(bad(res.error));
  if ((res.data ?? []).length !== count) return fail(gone);
  refreshModules(projectId);
  return { ok: true };
}
