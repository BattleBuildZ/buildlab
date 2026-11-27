"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { designSchema, emptyDesign, type Body } from "@/lib/design/types";
import { checkMesh, parseStl } from "@/lib/model/geometry";
import type { ActionResult } from "@/lib/result";
import { BUCKET, assetMeta, ownsProject, registerAsset, removeObjects, userId, type Supa } from "@/lib/server/assets";
import { createClient } from "@/lib/supabase/server";

const id = z.string().uuid("Unknown design.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const SETUP = "3D designs are not set up yet. Run migration 0005 in the Supabase SQL editor, then reload.";
const isMissing = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || e.code === "PGRST204" || /Could not find the|does not exist/i.test(e.message ?? "")));
const nameSchema = z.string().trim().min(1, "Give the design a name.").max(160, "Use 160 characters or fewer.");
const CONFLICT = "Another update was running at the same time. Nothing was lost; open the preview again and retry.";

function refresh(designId?: string) {
  revalidatePath("/tools/designs");
  if (designId) revalidatePath(`/tools/designs/${designId}`);
}

/* ------------------------------------------------------------------ create, rename, save, copy, delete */

export async function createDesign(name?: string): Promise<ActionResult<{ id: string }>> {
  const n = nameSchema.safeParse(name?.trim() || "Untitled design");
  if (!n.success) return fail(n.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase.from("designs").insert({ name: n.data, doc: emptyDesign() }).select("id");
  if (error) return fail(isMissing(error) ? SETUP : error.message);
  if ((data ?? []).length !== 1) return fail("The design was not created.");
  refresh();
  return { ok: true, data: { id: data![0].id as string } };
}

export async function renameDesign(designId: string, name: string): Promise<ActionResult> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  const n = nameSchema.safeParse(name);
  if (!n.success) return fail(n.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase.from("designs").update({ name: n.data }).eq("id", designId).select("name");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1 || data![0].name !== n.data) return fail("The new name was not saved.");
  refresh(designId);
  return { ok: true };
}

// The save is refused when the design was saved from another screen after this one was opened, so two screens can
// never silently overwrite each other.
export async function saveDesign(designId: string, doc: unknown, baseRevision: number): Promise<ActionResult<{ revision: number }>> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  if (!Number.isInteger(baseRevision) || baseRevision < 1) return fail("Unknown design version.");
  const parsed = designSchema.safeParse(doc);
  if (!parsed.success) return fail(`The design was not saved: ${parsed.error.issues[0]?.message ?? "it is not valid."}`);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("designs")
    .update({ doc: parsed.data, revision: baseRevision + 1 })
    .eq("id", designId)
    .eq("revision", baseRevision)
    .select("revision");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("This design was changed on another screen, or no longer exists. Reload to see the latest before editing.");
  if (data![0].revision !== baseRevision + 1) return fail("The design was not saved.");
  return { ok: true, data: { revision: baseRevision + 1 } };
}

export async function duplicateDesign(designId: string): Promise<ActionResult<{ id: string }>> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  const supabase = await createClient();
  const { data: src, error: e1 } = await supabase.from("designs").select("name,doc").eq("id", designId).maybeSingle();
  if (e1) return fail(e1.message);
  if (!src) return fail("That design no longer exists.");
  const copyName = `${String(src.name).slice(0, 150)} copy`;
  const { data, error } = await supabase.from("designs").insert({ name: copyName, doc: src.doc }).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("The copy was not created.");
  refresh();
  return { ok: true, data: { id: data![0].id as string } };
}

export async function deleteDesign(designId: string): Promise<ActionResult> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("designs").delete().eq("id", designId).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("That design was already deleted.");
  const { data: still } = await supabase.from("designs").select("id").eq("id", designId).maybeSingle();
  if (still) return fail("The design was not deleted.");
  refresh();
  return { ok: true };
}

/* ------------------------------------------------------------------ attach to a project */

export async function attachDesign(designId: string, projectId: string | null): Promise<ActionResult<{ projectId: string | null }>> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  if (projectId !== null && !id.safeParse(projectId).success) return fail("Unknown project.");
  const supabase = await createClient();
  if (projectId && !(await ownsProject(supabase, projectId))) return fail("That project no longer exists.");
  const { data, error } = await supabase.from("designs").update({ project_id: projectId }).eq("id", designId).select("project_id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1 || (data![0].project_id ?? null) !== projectId) return fail("The design was not attached.");
  refresh(designId);
  if (projectId) revalidatePath(`/projects/${projectId}`);
  return { ok: true, data: { projectId } };
}

/* ------------------------------------------------------------------ print checklist hand-off */

export type DesignPartRow = { rowId: string; bodyId: string | null; name: string; quantity: number | null; hash: string | null; completed: boolean; note: string | null };
export type DesignPartsPreview = { projectId: string; projectName: string; revision: number; rows: DesignPartRow[] };

async function loadForSend(supabase: Supa, designId: string) {
  const { data, error } = await supabase.from("designs").select("id,name,project_id,doc,revision").eq("id", designId).maybeSingle();
  if (error) return { ok: false as const, error: isMissing(error) ? SETUP : error.message };
  if (!data) return { ok: false as const, error: "That design no longer exists." };
  if (!data.project_id) return { ok: false as const, error: "Attach this design to a project first." };
  const doc = designSchema.safeParse(data.doc);
  if (!doc.success) return { ok: false as const, error: "The saved design could not be read. It was not changed." };
  const { data: proj } = await supabase.from("projects").select("id,name").eq("id", data.project_id).is("deleted_at", null).maybeSingle();
  if (!proj) return { ok: false as const, error: "The attached project no longer exists. Attach a different project." };
  const { data: rows, error: e2 } = await supabase
    .from("print_parts")
    .select("id,name,quantity,material,completed_at,design_body_id,design_synced,design_note,print_files(id,model_hash,asset_id,project_assets(storage_path,display_path))")
    .eq("project_id", data.project_id)
    .eq("design_id", designId);
  if (e2) return { ok: false as const, error: isMissing(e2) ? SETUP : e2.message };
  return { ok: true as const, design: { id: data.id as string, name: data.name as string, projectId: data.project_id as string, projectName: proj.name as string, revision: data.revision as number, bodies: doc.data.bodies as Body[] }, rows: rows ?? [] };
}

const printable = (bodies: Body[]) => bodies.filter((b) => b.parent === null && b.print);

type FileRow = { id: string; model_hash: string | null; asset_id: string | null; project_assets: { storage_path: string; display_path: string | null } | { storage_path: string; display_path: string | null }[] | null };
const generated = (r: { print_files: unknown }) => ((r.print_files ?? []) as FileRow[]).filter((f) => f.model_hash);

export async function previewDesignParts(designId: string): Promise<ActionResult<DesignPartsPreview>> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  const supabase = await createClient();
  const r = await loadForSend(supabase, designId);
  if (!r.ok) return fail(r.error);
  return {
    ok: true,
    data: {
      projectId: r.design.projectId,
      projectName: r.design.projectName,
      revision: r.design.revision,
      rows: r.rows.map((x) => ({ rowId: x.id as string, bodyId: (x.design_body_id as string | null) ?? null, name: x.name as string, quantity: (x.quantity as number | null) ?? null, hash: generated(x)[0]?.model_hash ?? null, completed: Boolean(x.completed_at), note: (x.design_note as string | null) ?? null })),
    },
  };
}

const sendSchema = z.array(z.object({ bodyId: z.string().min(1).max(64), hash: z.string().regex(/^[0-9a-f]{32}$/), meta: assetMeta.omit({ kind: true }).optional() })).max(200);
type Send = z.infer<typeof sendSchema>;

// The browser builds each STL from the design and uploads it. This action re-reads the saved design, then downloads each
// uploaded file and checks it is a closed solid whose fingerprint matches before any row is written. Sending twice leaves
// one part and one file per body. Names and quantities you edited by hand in the checklist are never overwritten.
export async function sendDesignParts(designId: string, expectedRevision: number, items: unknown): Promise<ActionResult<{ added: number; changed: number; files: number; flagged: number }>> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  const up = sendSchema.safeParse(items);
  if (!up.success) return fail("An upload could not be read. Try again.");
  const supabase = await createClient();
  const kept = new Set<string>();
  let result: ActionResult<{ added: number; changed: number; files: number; flagged: number }>;
  try {
    result = await sendInner(supabase, designId, expectedRevision, up.data, kept);
  } catch (e) {
    result = fail(e instanceof Error ? e.message : "The print checklist could not be updated.");
  }
  // Whatever happened, an uploaded STL that did not end up attached to a part is not left behind in storage. Only paths
  // inside this user's own folder are ever removed.
  const uid = await userId(supabase);
  const { data: d } = await supabase.from("designs").select("project_id").eq("id", designId).maybeSingle();
  if (uid && d?.project_id) {
    const prefix = `${uid}/${d.project_id}/`;
    const orphans = up.data.flatMap((u) => (u.meta ? [u.meta.storage_path, u.meta.display_path] : [])).filter((p): p is string => Boolean(p) && p!.startsWith(prefix) && !p!.includes("..") && !kept.has(p!));
    await removeObjects(supabase, orphans);
  }
  return result;
}

async function sendInner(supabase: Supa, designId: string, expectedRevision: number, list: Send, kept: Set<string>): Promise<ActionResult<{ added: number; changed: number; files: number; flagged: number }>> {
  const r = await loadForSend(supabase, designId);
  if (!r.ok) return fail(r.error);
  const { design } = r;
  if (design.revision !== expectedRevision) return fail("The design changed after you opened the preview. Open it again to review the new changes.");
  const bodies = printable(design.bodies);
  if (!bodies.length && !r.rows.length) return fail("No body is marked as a printed part. Tick \"Printed part\" on a body first.");
  const given = new Map(list.map((x) => [x.bodyId, x]));
  const rowByBody = new Map(r.rows.filter((x) => x.design_body_id).map((x) => [x.design_body_id as string, x]));

  // Check everything before writing anything.
  const uid = await userId(supabase);
  if (!uid) return fail("You are signed out. Sign in again and retry.");
  for (const b of bodies) {
    const g = given.get(b.id);
    if (!g) return fail(`"${b.name}" was not included. Open the preview again.`);
    const have = rowByBody.get(b.id);
    const haveHash = have ? generated(have)[0]?.model_hash : null;
    if (haveHash && haveHash === g.hash && !g.meta) continue;
    if (!g.meta) return fail(`The STL for "${b.name}" did not upload, so nothing was saved. Try again.`);
    const prefix = `${uid}/${design.projectId}/`;
    if (!g.meta.storage_path.startsWith(prefix) || g.meta.storage_path.includes("..")) return fail("That file was not uploaded to this project.");
    const dl = await supabase.storage.from(BUCKET).download(g.meta.storage_path);
    if (dl.error || !dl.data) return fail(`The STL for "${b.name}" did not reach storage, so nothing was saved. Try again.`);
    const bytes = new Uint8Array(await dl.data.arrayBuffer());
    if (bytes.byteLength !== g.meta.size_bytes) return fail(`The uploaded STL for "${b.name}" is damaged. Try again.`);
    let tris: Float32Array;
    try { tris = parseStl(bytes); } catch { return fail(`The uploaded file for "${b.name}" is not a valid binary STL.`); }
    const rep = checkMesh(tris);
    if (!rep.closed) return fail(`"${b.name}" is not a closed solid, so it was not sent. Shapes that only touch along an edge cause this; move one a little and try again.`);
    if (createHash("sha256").update(bytes).digest("hex").slice(0, 32) !== g.hash) return fail(`The uploaded STL for "${b.name}" does not match what was checked. Try again.`);
  }

  const { data: asm } = await supabase.from("assemblies").select("id,fabrication_type").eq("project_id", design.projectId);
  if (bodies.length && !(asm ?? []).some((a) => a.fabrication_type === "3d_printing")) {
    const { data, error } = await supabase.from("assemblies").insert({ project_id: design.projectId, name: "3D printing", fabrication_type: "3d_printing", sort_order: (asm ?? []).length }).select("id");
    if (error || (data ?? []).length !== 1) return fail(error?.message ?? "The 3D printing section was not created.");
  }

  let added = 0, changed = 0, files = 0, flagged = 0;
  const stray: { storage_path: string; display_path: string | null }[] = [];
  const { count } = await supabase.from("print_parts").select("id", { count: "exact", head: true }).eq("project_id", design.projectId);
  let sort = count ?? 0;
  for (const b of bodies) {
    const g = given.get(b.id)!;
    const want = { name: b.name, quantity: b.qty, material: b.material.trim() };
    const have = rowByBody.get(b.id);
    let partId = have?.id as string | undefined;
    if (!have) {
      const { data, error } = await supabase
        .from("print_parts")
        .insert({ project_id: design.projectId, name: want.name, quantity: want.quantity, material: want.material || null, sort_order: sort++, design_id: designId, design_body_id: b.id, design_synced: want })
        .select("id");
      if (error) return fail(error.code === "23505" ? CONFLICT : error.message);
      if ((data ?? []).length !== 1) return fail(`"${b.name}" was not saved.`);
      partId = data![0].id as string;
      added++;
    } else {
      const synced = (have.design_synced ?? {}) as { name?: string; quantity?: number; material?: string };
      // A value is only replaced when it is still what the design wrote last time: if you edited it in the checklist, your edit stays.
      const patch: Record<string, unknown> = {};
      if (have.name === synced.name && have.name !== want.name) patch.name = want.name;
      if (have.quantity === (synced.quantity ?? null) && have.quantity !== want.quantity) patch.quantity = want.quantity;
      if ((have.material ?? "") === (synced.material ?? "") && (have.material ?? "") !== want.material) patch.material = want.material || null;
      const syncedChanged = synced.name !== want.name || synced.quantity !== want.quantity || (synced.material ?? "") !== want.material;
      if (Object.keys(patch).length || syncedChanged || have.design_note) {
        const { data, error } = await supabase.from("print_parts").update({ ...patch, design_synced: want, design_note: null }).eq("id", have.id).select("id");
        if (error) return fail(error.message);
        if ((data ?? []).length !== 1) return fail(`"${have.name}" no longer exists. Open the preview again.`);
        if (Object.keys(patch).length) changed++;
      }
    }
    const haveHash = have ? generated(have)[0]?.model_hash : null;
    if (!partId || (haveHash === g.hash && !g.meta) || !g.meta) continue;
    const reg = await registerAsset(supabase, design.projectId, { ...g.meta, kind: "print_file" });
    if (!reg.ok) return reg;
    if (have) {
      for (const f of generated(have)) {
        await supabase.from("print_files").delete().eq("id", f.id);
        if (f.asset_id) await supabase.from("project_assets").delete().eq("id", f.asset_id);
        const a = Array.isArray(f.project_assets) ? f.project_assets[0] : f.project_assets;
        if (a) stray.push(a);
      }
    }
    const { data, error } = await supabase.from("print_files").insert({ print_part_id: partId, kind: "upload", asset_id: reg.id, filename: g.meta.original_filename, model_hash: g.hash }).select("id");
    if (error || (data ?? []).length !== 1) {
      await supabase.from("project_assets").delete().eq("id", reg.id);
      await removeObjects(supabase, [reg.meta.storage_path, reg.meta.display_path]);
      return fail(error?.code === "23505" ? CONFLICT : (error?.message ?? `The STL for "${b.name}" was not saved.`));
    }
    kept.add(reg.meta.storage_path);
    if (reg.meta.display_path) kept.add(reg.meta.display_path);
    files++;
  }
  // A part whose body was removed or is no longer marked as printed is kept, with a note, never deleted.
  const live = new Set(bodies.map((b) => b.id));
  for (const row of r.rows) {
    if (row.design_body_id && live.has(row.design_body_id as string)) continue;
    if (row.design_note) continue;
    const { data, error } = await supabase.from("print_parts").update({ design_note: "The design body behind this part was deleted or is no longer marked as a printed part. Keep or delete this part as you need." }).eq("id", row.id).select("id");
    if (error || (data ?? []).length !== 1) return fail(error?.message ?? `"${row.name}" could not be flagged.`);
    flagged++;
  }
  await removeObjects(supabase, stray.flatMap((s) => [s.storage_path, s.display_path]));
  await supabase.from("projects").update({ updated_at: new Date().toISOString() }).eq("id", design.projectId);
  revalidatePath(`/projects/${design.projectId}`);
  revalidatePath("/projects");
  revalidatePath("/");
  return { ok: true, data: { added, changed, files, flagged } };
}
