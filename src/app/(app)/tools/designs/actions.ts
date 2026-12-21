"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cutDims } from "@/lib/design/cutlist";
import { designSchema, emptyDesign, methodOf, round3, type Body } from "@/lib/design/types";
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
  revalidatePath("/v2/projects/[id]", "layout"); // the 2.0 Design tab shows the same rows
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
  if (projectId) { revalidatePath(`/projects/${projectId}`); revalidatePath("/v2/projects/[id]", "layout"); }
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
  revalidatePath("/v2/projects/[id]", "layout");
  revalidatePath("/projects");
  revalidatePath("/");
  return { ok: true, data: { added, changed, files, flagged } };
}

/* ------------------------------------------------------------------ wood cut list hand-off */

const SETUP6 = "Sending a cut list is not set up yet. Run migration 0006 in the Supabase SQL editor, then reload.";
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const cutSchema = z
  .array(z.object({ bodyId: z.string().min(1).max(64), dims: z.array(z.object({ label: z.string().trim().min(1).max(40), mm: z.number().finite().min(0).max(100000) })).min(1).max(6) }))
  .max(200);
type CutSynced = { name?: string; material?: string; quantity?: number; dims?: Record<string, number> };

// Adds the design's Wood bodies to the attached project's cut list, or updates the rows it added before. Names, materials and
// quantities come from the saved design. Sizes of a box or cylinder are worked out here from its numbers; sizes of a sketch or
// combine come from the editor, which has built the shape. A value is only replaced when it is still what the design wrote
// last time, so anything you edited in the cut list stays. A row whose body is gone is flagged, never deleted.
export async function sendDesignCutList(designId: string, expectedRevision: number, given: unknown): Promise<ActionResult<{ added: number; changed: number; kept: number; flagged: number }>> {
  if (!id.safeParse(designId).success) return fail("Unknown design.");
  const parsed = cutSchema.safeParse(given);
  if (!parsed.success) return fail("The cut list could not be read. Reload the editor and try again.");
  const supabase = await createClient();
  const { data: d, error } = await supabase.from("designs").select("id,project_id,doc,revision").eq("id", designId).maybeSingle();
  if (error) return fail(isMissing(error) ? SETUP : error.message);
  if (!d) return fail("That design no longer exists.");
  if (!d.project_id) return fail("Attach this design to a project first.");
  if ((d.revision as number) !== expectedRevision) return fail("The design is still saving or changed. Wait a moment and try again.");
  const doc = designSchema.safeParse(d.doc);
  if (!doc.success) return fail("The saved design could not be read. It was not changed.");
  const projectId = d.project_id as string;
  const { data: proj } = await supabase.from("projects").select("id").eq("id", projectId).is("deleted_at", null).maybeSingle();
  if (!proj) return fail("The attached project no longer exists. Attach a different project.");

  const wood = (doc.data.bodies as Body[]).filter((b) => b.parent === null && methodOf(b) === "wood");
  const sent = new Map(parsed.data.map((x) => [x.bodyId, x.dims]));
  const want = new Map<string, { b: Body; synced: Required<CutSynced> }>();
  for (const b of wood) {
    const own = b.kind === "box" || b.kind === "cylinder" ? cutDims(b, undefined) : sent.get(b.id) ?? [];
    if (!own.length) return fail(`"${b.name}" has no sizes yet. Wait for the shape to build, then try again.`);
    want.set(b.id, { b, synced: { name: b.name, material: b.material.trim(), quantity: b.qty, dims: Object.fromEntries(own.map((x) => [norm(x.label), round3(x.mm)])) } });
  }
  const { data: rows, error: e2 } = await supabase
    .from("cut_list_items")
    .select("id,name,material,quantity,design_body_id,design_synced,design_note,needs_review,review_note,cut_item_dimensions(id,label,mm,sort_order)")
    .eq("project_id", projectId)
    .eq("design_id", designId);
  if (e2) return fail(isMissing(e2) ? SETUP6 : e2.message);
  type Row = NonNullable<typeof rows>[number];
  const byBody = new Map((rows ?? []).filter((r) => r.design_body_id).map((r) => [r.design_body_id as string, r]));
  if (!want.size && !(rows ?? []).length) return fail("No body is marked Wood. Select a body and choose Wood under Fabrication first.");

  const { data: asm } = await supabase.from("assemblies").select("id,fabrication_type,sort_order").eq("project_id", projectId).order("sort_order");
  let assemblyId = (asm ?? []).find((a) => a.fabrication_type === "woodworking")?.id as string | undefined;
  if (!assemblyId && want.size) {
    const ins = await supabase.from("assemblies").insert({ project_id: projectId, name: "Wood parts", fabrication_type: "woodworking", sort_order: (asm ?? []).length }).select("id");
    if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error?.message ?? "The wood section was not created.");
    assemblyId = ins.data![0].id as string;
  }
  const { count } = await supabase.from("cut_list_items").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  let sort = count ?? 0;
  let added = 0, changed = 0, kept = 0, flagged = 0;

  for (const [bodyId, { b, synced }] of want) {
    const have: Row | undefined = byBody.get(bodyId);
    const dimEntries = Object.entries(synced.dims);
    if (!have) {
      const ins = await supabase
        .from("cut_list_items")
        .insert({ project_id: projectId, assembly_id: assemblyId, name: synced.name, material: synced.material || null, quantity: synced.quantity, sort_order: sort++, design_id: designId, design_body_id: bodyId, design_synced: synced })
        .select("id");
      if (ins.error) return fail(ins.error.code === "23505" ? CONFLICT : ins.error.message);
      if ((ins.data ?? []).length !== 1) return fail(`"${b.name}" was not saved.`);
      const itemId = ins.data![0].id as string;
      const dd = await supabase.from("cut_item_dimensions").insert(dimEntries.map(([label, mm], i) => ({ cut_list_item_id: itemId, label, mm, inch: null, sort_order: i }))).select("id");
      if (dd.error || (dd.data ?? []).length !== dimEntries.length) {
        await supabase.from("cut_list_items").delete().eq("id", itemId);
        return fail(dd.error?.message ?? `The sizes of "${b.name}" were not saved.`);
      }
      added++;
      continue;
    }
    const was = (have.design_synced ?? {}) as CutSynced;
    const patch: Record<string, unknown> = {};
    if (have.name === was.name && have.name !== synced.name) patch.name = synced.name;
    if (have.quantity === (was.quantity ?? null) && have.quantity !== synced.quantity) patch.quantity = synced.quantity;
    if ((have.material ?? "") === (was.material ?? "") && (have.material ?? "") !== synced.material) patch.material = synced.material || null;
    let touched = Object.keys(patch).length > 0;
    const dimRows = (have.cut_item_dimensions ?? []) as { id: string; label: string; mm: number | null; sort_order: number }[];
    for (const [label, mm] of dimEntries) {
      const row = dimRows.find((x) => norm(x.label) === label);
      if (!row) {
        const ins = await supabase.from("cut_item_dimensions").insert({ cut_list_item_id: have.id, label, mm, inch: null, sort_order: dimRows.length }).select("id");
        if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error?.message ?? `A size of "${have.name}" was not saved.`);
        touched = true;
        continue;
      }
      if (row.mm !== null && Math.abs(Number(row.mm) - mm) < 0.0005) continue;
      const old = was.dims?.[label];
      if (row.mm !== null && old !== undefined && Math.abs(Number(row.mm) - old) < 0.0005) {
        const up = await supabase.from("cut_item_dimensions").update({ mm }).eq("id", row.id).select("id"); // inch is never touched
        if (up.error || (up.data ?? []).length !== 1) return fail(up.error?.message ?? `A size of "${have.name}" was not saved.`);
        touched = true;
      } else kept++;
    }
    if (Object.keys(patch).length || touched || have.design_note || JSON.stringify(was) !== JSON.stringify(synced)) {
      const up = await supabase.from("cut_list_items").update({ ...patch, design_synced: synced, design_note: null }).eq("id", have.id).select("id");
      if (up.error) return fail(up.error.message);
      if ((up.data ?? []).length !== 1) return fail(`"${have.name}" no longer exists. Try again.`);
      if (touched) changed++;
    }
  }
  // A row whose body was deleted or is no longer Wood is kept and flagged, never deleted.
  for (const r of rows ?? []) {
    if (r.design_body_id && want.has(r.design_body_id as string)) continue;
    if (r.design_note) continue;
    const note = "The design body behind this row was deleted or is no longer marked Wood. Keep or delete this row as you need.";
    const up = await supabase.from("cut_list_items").update({ design_note: note, needs_review: true, review_note: r.needs_review && r.review_note ? `${r.review_note} | ${note}` : note }).eq("id", r.id).select("id");
    if (up.error || (up.data ?? []).length !== 1) return fail(up.error?.message ?? `"${r.name}" could not be flagged.`);
    flagged++;
  }
  await supabase.from("projects").update({ updated_at: new Date().toISOString() }).eq("id", projectId);
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/cut-sheet`);
  revalidatePath("/v2/projects/[id]", "layout");
  revalidatePath("/projects");
  revalidatePath("/");
  return { ok: true, data: { added, changed, kept, flagged } };
}
