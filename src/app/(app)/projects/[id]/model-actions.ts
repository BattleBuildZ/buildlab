"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exportProblem, printableProblems } from "@/lib/model/geometry";
import { dimsRecord, planCutSync, planPrintSync, type CutPlan, type PrintPlan } from "@/lib/model/plan";
import { draftSteps, type DraftPhase } from "@/lib/model/steps";
import { modelSchema, round3 } from "@/lib/model/types";
import type { ActionResult } from "@/lib/result";
import { assetMeta, ownsProject, registerAsset, removeObjects, userId, type Supa } from "@/lib/server/assets";
import { MISSING_TABLE_HELP, isMissingColumn, loadCutRows, loadModel, loadPrintRows, stlFor, stlHashFor } from "@/lib/server/model-data";
import { createClient } from "@/lib/supabase/server";

const id = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const CONFLICT = "Another update was running at the same time. Nothing was lost; open the preview again and retry.";

async function touch(supabase: Supa, projectId: string) {
  await supabase.from("projects").update({ updated_at: new Date().toISOString() }).eq("id", projectId);
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/workbench`);
  revalidatePath("/projects");
  revalidatePath("/");
}

/* ------------------------------------------------------------------ save the model */

export async function saveModel(projectId: string, doc: unknown, baseRevision: number): Promise<ActionResult<{ revision: number }>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  if (!Number.isInteger(baseRevision) || baseRevision < 0) return fail("Unknown model version.");
  const parsed = modelSchema.safeParse(doc);
  if (!parsed.success) return fail(`The model was not saved: ${parsed.error.issues[0]?.message ?? "it is not valid."}`);
  const supabase = await createClient();
  if (!(await ownsProject(supabase, projectId))) return fail("That project no longer exists.");

  if (baseRevision === 0) {
    const { data, error } = await supabase.from("project_models").insert({ project_id: projectId, doc: parsed.data, revision: 1 }).select("revision");
    if (error) {
      if (error.code === "23505") return fail("This model was saved from another screen. Reload to see the latest before editing.");
      if (error.code === "42P01" || error.code === "PGRST205") return fail(MISSING_TABLE_HELP);
      return fail(error.message);
    }
    if ((data ?? []).length !== 1) return fail("The model was not saved.");
    revalidatePath(`/projects/${projectId}/workbench`);
    return { ok: true, data: { revision: 1 } };
  }
  const { data, error } = await supabase
    .from("project_models")
    .update({ doc: parsed.data, revision: baseRevision + 1 })
    .eq("project_id", projectId)
    .eq("revision", baseRevision)
    .select("revision");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("This model was changed on another screen. Reload to see the latest before editing.");
  if (data![0].revision !== baseRevision + 1) return fail("The model was not saved.");
  return { ok: true, data: { revision: baseRevision + 1 } };
}

/* ------------------------------------------------------------------ cut list from the model */

export type CutPreview = { plan: CutPlan; revision: number; hasWood: boolean };

async function cutPlanFor(supabase: Supa, projectId: string) {
  const [m, c] = await Promise.all([loadModel(supabase, projectId), loadCutRows(supabase, projectId)]);
  if (!m.ok) return fail(m.error);
  if (!c.ok) return fail(c.error);
  return { ok: true as const, model: m, rows: c.rows, assemblies: c.assemblies, plan: planCutSync(m.doc.pieces, c.rows) };
}

export async function previewCutList(projectId: string): Promise<ActionResult<CutPreview>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const supabase = await createClient();
  const r = await cutPlanFor(supabase, projectId);
  if (!r.ok) return r;
  return { ok: true, data: { plan: r.plan, revision: r.model.revision, hasWood: r.model.doc.pieces.some((p) => p.method === "wood") } };
}

export async function applyCutList(projectId: string, expectedRevision: number): Promise<ActionResult<{ added: number; changed: number; flagged: number }>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const supabase = await createClient();
  const r = await cutPlanFor(supabase, projectId);
  if (!r.ok) return r;
  if (r.model.revision !== expectedRevision) return fail("The model changed after you opened the preview. Open it again to review the new changes.");
  const { plan, assemblies } = r;
  if (!plan.items.length && !plan.orphans.length) return fail("There are no wood pieces in the model to add.");

  const wood = assemblies.filter((a) => a.fabrication_type === "woodworking");
  const byName = new Map(wood.map((a) => [norm(a.name), a.id]));
  let asmCount = assemblies.length;
  async function assemblyFor(group: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
    const key = norm(group);
    const have = key ? byName.get(key) : wood[0]?.id;
    if (have) return { ok: true, id: have };
    const name = group.trim() || "Wood parts";
    const { data, error } = await supabase.from("assemblies").insert({ project_id: projectId, name, fabrication_type: "woodworking", sort_order: asmCount++ }).select("id");
    if (error || (data ?? []).length !== 1) return { ok: false, error: error?.message ?? "The cut list group was not created." };
    const aid = data![0].id as string;
    if (key) byName.set(key, aid);
    else wood.push({ id: aid, name, fabrication_type: "woodworking", sort_order: asmCount });
    return { ok: true, id: aid };
  }

  let added = 0, changed = 0, flagged = 0;
  const { count: baseCount } = await supabase.from("cut_list_items").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  let sort = baseCount ?? 0;

  for (const it of plan.items) {
    // Record what the MODEL said, not what was written, so a name or material you edited in the cut list is never taken for the model's.
    const synced = { name: it.modelName, material: it.modelMaterial, group: it.group, quantity: it.quantity, dims: dimsRecord(it.dims) };
    if (it.kind === "add") {
      const a = await assemblyFor(it.group);
      if (!a.ok) return fail(a.error);
      const { data, error } = await supabase
        .from("cut_list_items")
        .insert({ project_id: projectId, assembly_id: a.id, name: it.name, material: it.material || null, quantity: it.quantity, sort_order: sort++, model_key: it.modelKey, model_piece_ids: it.pieceIds, model_synced: synced })
        .select("id");
      if (error) return fail(error.code === "23505" ? CONFLICT : error.message);
      if ((data ?? []).length !== 1) return fail(`"${it.name}" was not saved.`);
      const itemId = data![0].id as string;
      const { data: dims, error: dErr } = await supabase
        .from("cut_item_dimensions")
        .insert(it.dims.map((d, i) => ({ cut_list_item_id: itemId, label: d.label, mm: round3(d.mm), inch: null, sort_order: i })))
        .select("id");
      if (dErr || (dims ?? []).length !== it.dims.length) {
        await supabase.from("cut_list_items").delete().eq("id", itemId);
        return fail(dErr?.message ?? `The dimensions of "${it.name}" were not saved.`);
      }
      added++;
      continue;
    }
    if ((it.kind === "same" && !it.relink) || !it.rowId) continue;
    const row = r.rows.find((x) => x.id === it.rowId)!;
    // Keep the checked-off count when the quantity shrinks: the highest-numbered tiles are the ones that get removed.
    if (it.moveCompleted > 0) {
      const { data: units } = await supabase.from("cut_units").select("id,unit_index,completed_at").eq("cut_list_item_id", it.rowId).order("unit_index");
      const keep = (units ?? []).filter((u) => (u.unit_index as number) <= it.quantity);
      const need = it.moveCompleted - keep.filter((u) => u.completed_at).length;
      const toMark = keep.filter((u) => !u.completed_at).slice(0, Math.max(0, need)).map((u) => u.id as string);
      if (toMark.length) {
        const { data, error } = await supabase.from("cut_units").update({ completed_at: new Date().toISOString() }).in("id", toMark).select("id");
        if (error || (data ?? []).length !== toMark.length) return fail(error?.message ?? "Could not keep your checked-off pieces. Nothing further was changed.");
      }
    }
    const patch: Record<string, unknown> = { name: it.name, material: it.material || null, quantity: it.quantity, model_piece_ids: it.pieceIds, model_synced: synced };
    if (it.review) {
      patch.needs_review = true;
      patch.review_note = row.needs_review && row.review_note ? `${row.review_note} | ${it.review}` : it.review;
      flagged++;
    }
    const { data, error } = await supabase.from("cut_list_items").update(patch).eq("id", it.rowId).eq("project_id", projectId).select("id,quantity");
    if (error) return fail(error.message);
    if ((data ?? []).length !== 1) return fail(`"${row.name}" no longer exists. Open the preview again.`);
    for (const d of it.dims) {
      const have = row.dims.find((x) => x.label.trim().toLowerCase() === d.label);
      if (have) {
        if (have.mm !== null && Math.abs(have.mm - d.mm) < 0.0005) continue;
        const { data: u, error: e } = await supabase.from("cut_item_dimensions").update({ mm: round3(d.mm) }).eq("id", have.id).select("id"); // inch is never touched
        if (e || (u ?? []).length !== 1) return fail(e?.message ?? `A dimension of "${row.name}" was not saved.`);
      } else {
        const { data: u, error: e } = await supabase.from("cut_item_dimensions").insert({ cut_list_item_id: it.rowId, label: d.label, mm: round3(d.mm), inch: null, sort_order: row.dims.length }).select("id");
        if (e || (u ?? []).length !== 1) return fail(e?.message ?? `A dimension of "${row.name}" was not saved.`);
      }
    }
    changed++;
  }
  for (const o of plan.orphans) {
    const row = r.rows.find((x) => x.id === o.rowId)!;
    const { data, error } = await supabase
      .from("cut_list_items")
      .update({ needs_review: true, review_note: row.needs_review && row.review_note ? `${row.review_note} | ${o.review}` : o.review, model_piece_ids: [] })
      .eq("id", o.rowId)
      .select("id");
    if (error || (data ?? []).length !== 1) return fail(error?.message ?? `"${row.name}" could not be flagged.`);
    flagged++;
  }

  // Read it back: a second plan on what is now stored must have nothing left to do.
  const after = await cutPlanFor(supabase, projectId);
  if (!after.ok) return after;
  if (after.plan.items.some((i) => i.kind !== "same") || after.plan.orphans.length) return fail("The cut list was updated, but it does not match the model yet. Open the preview again to see what is left.");
  await touch(supabase, projectId);
  return { ok: true, data: { added, changed, flagged } };
}

/* ------------------------------------------------------------------ print checklist from the model */

export type PrintPreview = { plan: PrintPlan; revision: number; problems: { id: string; name: string; reason: string }[]; hasPrint: boolean };

async function printPlanFor(supabase: Supa, projectId: string) {
  const [m, p] = await Promise.all([loadModel(supabase, projectId), loadPrintRows(supabase, projectId)]);
  if (!m.ok) return fail(m.error);
  if (!p.ok) return fail(p.error);
  const problems = printableProblems(m.doc.pieces);
  const okPieces = m.doc.pieces.filter((x) => x.method !== "print" || !problems.some((q) => q.id === x.id));
  return { ok: true as const, model: m, rows: p.rows, problems, plan: planPrintSync(okPieces, p.rows, stlHashFor) };
}

export async function previewPrintParts(projectId: string): Promise<ActionResult<PrintPreview>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const supabase = await createClient();
  const r = await printPlanFor(supabase, projectId);
  if (!r.ok) return r;
  return { ok: true, data: { plan: r.plan, revision: r.model.revision, problems: r.problems, hasPrint: r.model.doc.pieces.some((p) => p.method === "print") } };
}

const uploadSchema = z.object({ modelKey: z.string().min(1).max(100), meta: assetMeta.omit({ kind: true }) });

// The browser generates each STL from the model and uploads it to storage. This action recomputes what the file must
// be, checks the upload against it, and only then writes the rows. Sending it twice leaves the same single file.
export async function applyPrintParts(projectId: string, expectedRevision: number, uploads: unknown): Promise<ActionResult<{ added: number; changed: number; files: number }>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const up = z.array(uploadSchema).max(200).safeParse(uploads);
  if (!up.success) return fail("An upload could not be read. Try again.");
  const supabase = await createClient();
  const kept = new Set<string>();
  let result: ActionResult<{ added: number; changed: number; files: number }>;
  try {
    result = await applyPrintPartsInner(supabase, projectId, expectedRevision, up.data, kept);
  } catch (e) {
    result = fail(e instanceof Error ? e.message : "The print checklist could not be updated.");
  }
  // Whatever happened, an uploaded STL that did not end up attached to a part is not left behind in storage. Only paths
  // inside this user's folder for this project are ever removed.
  const uid = await userId(supabase);
  if (uid) {
    const prefix = `${uid}/${projectId}/`;
    const orphans = up.data.flatMap((u) => [u.meta.storage_path, u.meta.display_path]).filter((p): p is string => Boolean(p) && p!.startsWith(prefix) && !p!.includes("..") && !kept.has(p!));
    await removeObjects(supabase, orphans);
  }
  return result;
}

async function applyPrintPartsInner(supabase: Supa, projectId: string, expectedRevision: number, uploadList: z.infer<typeof uploadSchema>[], kept: Set<string>): Promise<ActionResult<{ added: number; changed: number; files: number }>> {
  const up = { data: uploadList };
  const r = await printPlanFor(supabase, projectId);
  if (!r.ok) return r;
  if (r.model.revision !== expectedRevision) return fail("The model changed after you opened the preview. Open it again to review the new changes.");
  const { plan } = r;
  if (!plan.items.length && !plan.orphans.length) return fail(r.problems.length ? `Nothing can be exported: ${r.problems.map((p) => `${p.name} (${p.reason})`).join("; ")}` : "There are no 3D printed pieces in the model.");

  const uploaded = new Map(up.data.map((u) => [u.modelKey, u.meta]));
  const stray: { storage_path: string; display_path: string | null }[] = [];
  // Validate every upload against the plan before writing anything.
  for (const it of plan.items) {
    if (it.file === "current") continue;
    const meta = uploaded.get(it.modelKey);
    if (!meta) return fail(`The STL for "${it.name}" did not upload, so nothing was saved. Try again.`);
    const piece = r.model.doc.pieces.find((p) => p.id === it.sampleId)!;
    const reason = exportProblem(piece);
    if (reason) return fail(`"${it.name}" cannot be exported: ${reason}`);
    if (meta.size_bytes !== stlFor(piece).size) return fail(`The uploaded STL for "${it.name}" does not match the model. Try again.`);
  }

  // The print checklist section only shows for projects with a 3D printing assembly, so make sure one exists.
  const { data: asm } = await supabase.from("assemblies").select("id,fabrication_type").eq("project_id", projectId);
  if (plan.items.length && !(asm ?? []).some((a) => a.fabrication_type === "3d_printing")) {
    const { data, error } = await supabase.from("assemblies").insert({ project_id: projectId, name: "3D printing", fabrication_type: "3d_printing", sort_order: (asm ?? []).length }).select("id");
    if (error || (data ?? []).length !== 1) return fail(error?.message ?? "The 3D printing section was not created.");
  }

  let added = 0, changed = 0, files = 0;
  const { count: baseCount } = await supabase.from("print_parts").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  let sort = baseCount ?? 0;
  for (const it of plan.items) {
    const synced = { name: it.modelName, quantity: it.quantity, dims: dimsRecord(it.dims) };
    let partId = it.rowId;
    if (it.kind === "add") {
      const { data, error } = await supabase
        .from("print_parts")
        .insert({ project_id: projectId, name: it.name, quantity: it.quantity, material: it.material || null, sort_order: sort++, model_key: it.modelKey, model_piece_ids: it.pieceIds, model_synced: synced })
        .select("id");
      if (error) return fail(error.code === "23505" ? CONFLICT : error.message);
      if ((data ?? []).length !== 1) return fail(`"${it.name}" was not saved.`);
      partId = data![0].id as string;
      added++;
    } else if ((it.kind === "change" || it.relink) && partId) {
      const { data, error } = await supabase
        .from("print_parts")
        .update({ name: it.name, quantity: it.quantity, model_piece_ids: it.pieceIds, model_synced: synced, model_note: it.note })
        .eq("id", partId)
        .eq("project_id", projectId)
        .select("id");
      if (error) return fail(error.message);
      if ((data ?? []).length !== 1) return fail(`"${it.name}" no longer exists. Open the preview again.`);
      changed++;
    }
    if (it.file === "current" || !partId) continue;
    const meta = uploaded.get(it.modelKey)!;
    const reg = await registerAsset(supabase, projectId, { ...meta, kind: "print_file" });
    if (!reg.ok) return reg;
    // Drop the previous generated file (rows and objects) before attaching the new one.
    const { data: old } = await supabase.from("print_files").select("id,asset_id,project_assets(storage_path,display_path)").eq("print_part_id", partId).not("model_hash", "is", null);
    for (const f of old ?? []) {
      await supabase.from("print_files").delete().eq("id", f.id);
      const a = (Array.isArray(f.project_assets) ? f.project_assets[0] : f.project_assets) as { storage_path: string; display_path: string | null } | null;
      if (f.asset_id) await supabase.from("project_assets").delete().eq("id", f.asset_id);
      if (a) stray.push(a);
    }
    const { data, error } = await supabase
      .from("print_files")
      .insert({ print_part_id: partId, kind: "upload", asset_id: reg.id, filename: meta.original_filename, model_hash: it.hash })
      .select("id");
    if (error || (data ?? []).length !== 1) {
      await supabase.from("project_assets").delete().eq("id", reg.id);
      await removeObjects(supabase, [reg.meta.storage_path, reg.meta.display_path]);
      return fail(error?.code === "23505" ? CONFLICT : (error?.message ?? `The STL for "${it.name}" was not saved.`));
    }
    kept.add(reg.meta.storage_path);
    if (reg.meta.display_path) kept.add(reg.meta.display_path);
    files++;
  }
  for (const o of plan.orphans) {
    const { data, error } = await supabase
      .from("print_parts")
      .update({ model_note: "The 3D model piece behind this part was deleted or is no longer a printed part. Keep or delete this part as you need.", model_piece_ids: [] })
      .eq("id", o.rowId)
      .select("id");
    if (error || (data ?? []).length !== 1) return fail(error?.message ?? `"${o.name}" could not be flagged.`);
  }
  await removeObjects(supabase, stray.flatMap((s) => [s.storage_path, s.display_path]));

  const after = await printPlanFor(supabase, projectId);
  if (!after.ok) return after;
  if (after.plan.items.some((i) => i.kind !== "same")) return fail("The print checklist was updated, but it does not match the model yet. Open the preview again to see what is left.");
  await touch(supabase, projectId);
  return { ok: true, data: { added, changed, files } };
}

/* ------------------------------------------------------------------ draft build steps */

export type StepDraftPreview = { phases: (Omit<DraftPhase, "steps"> & { steps: (DraftPhase["steps"][number] & { exists: boolean })[]; exists: boolean })[]; existingSteps: number };

async function draftFor(supabase: Supa, projectId: string) {
  const [hw, cut, pr, ph, st] = await Promise.all([
    supabase.from("hardware_items").select("id,name,quantity_required,notes").eq("project_id", projectId).order("sort_order").order("created_at"),
    supabase.from("cut_list_items").select("id,name,material,quantity,fabrication_note,cut_item_dimensions(label,mm,inch,sort_order)").eq("project_id", projectId).order("sort_order").order("created_at"),
    supabase.from("print_parts").select("id,name,quantity,material,infill,supports,orientation").eq("project_id", projectId).order("sort_order").order("created_at"),
    supabase.from("build_phases").select("id,draft_key,sort_order").eq("project_id", projectId),
    supabase.from("build_steps").select("id,draft_key,phase_id,sort_order").eq("project_id", projectId),
  ]);
  const err = [hw, cut, pr, ph, st].find((x) => x.error)?.error;
  if (err) return { ok: false as const, error: isMissingColumn(err) ? MISSING_TABLE_HELP : err.message };
  const draft = draftSteps({
    hardware: (hw.data ?? []) as never,
    cut: (cut.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, material: c.material as string | null, quantity: c.quantity as number, fabrication_note: c.fabrication_note as string | null, dims: ((c.cut_item_dimensions ?? []) as { label: string; mm: number | null; inch: number | null; sort_order: number }[]).sort((a, b) => a.sort_order - b.sort_order) })),
    print: (pr.data ?? []) as never,
  });
  return { ok: true as const, draft, phases: ph.data ?? [], steps: st.data ?? [] };
}

export async function previewDraftSteps(projectId: string): Promise<ActionResult<StepDraftPreview>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const supabase = await createClient();
  const d = await draftFor(supabase, projectId);
  if (!d.ok) return fail(d.error);
  const haveSteps = new Set(d.steps.map((s) => s.draft_key as string | null).filter(Boolean));
  const havePhases = new Set(d.phases.map((s) => s.draft_key as string | null).filter(Boolean));
  return {
    ok: true,
    data: { existingSteps: d.steps.length, phases: d.draft.map((p) => ({ ...p, exists: havePhases.has(p.key), steps: p.steps.map((s) => ({ ...s, exists: haveSteps.has(s.key) })) })) },
  };
}

const pickSchema = z.array(z.object({ key: z.string().min(1).max(100), title: z.string().trim().min(1, "A step needs a title.").max(200), instructions: z.string().trim().max(4000) })).max(300);

// Adds the chosen draft steps after any existing steps. Existing steps, phases and ticks are never touched, and a draft
// key that is already in the project is skipped, so repeating this cannot create duplicates.
export async function applyDraftSteps(projectId: string, picks: unknown): Promise<ActionResult<{ added: number; skipped: number }>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const p = pickSchema.safeParse(picks);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the steps and try again.");
  if (!p.data.length) return fail("Choose at least one step to add.");
  const supabase = await createClient();
  const d = await draftFor(supabase, projectId);
  if (!d.ok) return fail(d.error);
  const haveSteps = new Set(d.steps.map((s) => s.draft_key as string | null).filter(Boolean));
  const phaseId = new Map(d.phases.filter((x) => x.draft_key).map((x) => [x.draft_key as string, x.id as string]));
  let phaseSort = d.phases.length;
  let stepSort = d.steps.length;
  let added = 0, skipped = 0;
  const chosen = new Map(p.data.map((x) => [x.key, x]));
  for (const ph of d.draft) {
    const steps = ph.steps.filter((s) => chosen.has(s.key));
    if (!steps.length) continue;
    let pid = phaseId.get(ph.key);
    if (!pid) {
      const { data, error } = await supabase.from("build_phases").insert({ project_id: projectId, name: ph.name, sort_order: phaseSort++, draft_key: ph.key }).select("id");
      if (error?.code === "23505") {
        const { data: again } = await supabase.from("build_phases").select("id").eq("project_id", projectId).eq("draft_key", ph.key).maybeSingle();
        pid = again?.id as string | undefined;
      } else if (error || (data ?? []).length !== 1) return fail(error?.message ?? `The "${ph.name}" phase was not saved.`);
      else pid = data![0].id as string;
      if (!pid) return fail(CONFLICT);
      phaseId.set(ph.key, pid);
    }
    for (const s of steps) {
      if (haveSteps.has(s.key)) { skipped++; continue; }
      const c = chosen.get(s.key)!;
      const { data, error } = await supabase
        .from("build_steps")
        .insert({ project_id: projectId, phase_id: pid, title: c.title, instructions: c.instructions || null, sort_order: stepSort++, draft_key: s.key })
        .select("id");
      if (error?.code === "23505") { skipped++; continue; }
      if (error || (data ?? []).length !== 1) return fail(error?.message ?? `"${c.title}" was not saved.`);
      added++;
    }
  }
  await touch(supabase, projectId);
  return { ok: true, data: { added, skipped } };
}
