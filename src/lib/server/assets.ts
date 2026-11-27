// Server-only helpers shared by the file actions and the model actions. Not a "use server" module, so none of this is
// callable from the browser.
import { z } from "zod";
import { ASSET_KINDS, MAX_UPLOAD_BYTES } from "@/lib/files";
import type { createClient } from "@/lib/supabase/server";

export const BUCKET = "project-files";
export type Supa = Awaited<ReturnType<typeof createClient>>;
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
const text = (max: number) => z.string().trim().max(max);

export async function userId(supabase: Supa) {
  const { data } = await supabase.auth.getClaims();
  return (data?.claims?.sub as string | undefined) ?? null;
}

export async function ownsProject(supabase: Supa, projectId: string) {
  const { data } = await supabase.from("projects").select("id").eq("id", projectId).is("deleted_at", null).maybeSingle();
  return Boolean(data);
}

export async function removeObjects(supabase: Supa, paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => Boolean(p));
  if (list.length) await supabase.storage.from(BUCKET).remove(list);
}

export const assetMeta = z.object({
  kind: z.enum(ASSET_KINDS),
  storage_path: z.string().min(1).max(600),
  display_path: z.string().max(600).nullable().optional().transform((v) => v ?? null),
  original_filename: text(255).min(1),
  mime_type: z.string().max(120).nullable().optional().transform((v) => v ?? null),
  size_bytes: z.number().int().min(0).max(MAX_UPLOAD_BYTES),
  width_px: z.number().int().positive().max(100000).nullable().optional().transform((v) => v ?? null),
  height_px: z.number().int().positive().max(100000).nullable().optional().transform((v) => v ?? null),
});
export type AssetMeta = z.infer<typeof assetMeta>;

// Registers an uploaded object: checks the path belongs to this user and project, checks the file really exists in
// Storage, and only then writes the row. Returns the new asset id.
export async function registerAsset(supabase: Supa, projectId: string, input: unknown): Promise<{ ok: true; id: string; meta: AssetMeta } | { ok: false; error: string }> {
  const m = assetMeta.safeParse(input);
  if (!m.success) return fail(first(m.error));
  const uid = await userId(supabase);
  if (!uid) return fail("You are signed out. Sign in again and retry.");
  const prefix = `${uid}/${projectId}/`;
  for (const p of [m.data.storage_path, m.data.display_path]) {
    if (p && (!p.startsWith(prefix) || p.includes(".."))) return fail("That file was not uploaded to this project.");
  }
  for (const p of [m.data.storage_path, m.data.display_path]) {
    if (!p) continue;
    const { error } = await supabase.storage.from(BUCKET).createSignedUrl(p, 30);
    if (error) return fail("The upload did not reach storage, so it was not saved. Try again.");
  }
  const { data, error } = await supabase
    .from("project_assets")
    .insert({ project_id: projectId, storage_bucket: BUCKET, ...m.data })
    .select("id");
  if (error || (data ?? []).length !== 1) {
    await removeObjects(supabase, [m.data.storage_path, m.data.display_path]);
    return fail(error?.message ?? "The file was not saved.");
  }
  return { ok: true, id: data![0].id as string, meta: m.data };
}

