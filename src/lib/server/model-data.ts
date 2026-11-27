// Server-side reads for the 3D model features. Not a "use server" module: nothing here is callable from the browser.
import { createHash } from "node:crypto";
import { pieceTriangles, stlBinary } from "@/lib/model/geometry";
import type { CutRow, CutSynced, PrintRow } from "@/lib/model/plan";
import { emptyModel, modelSchema, type ModelDoc, type Piece } from "@/lib/model/types";
import type { Supa } from "./assets";

export const MISSING_TABLE_HELP = "3D model storage is not set up yet. Run migration 0004 in the Supabase SQL editor, then reload.";
const isMissingTable = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || /Could not find the table|does not exist/i.test(e.message ?? "")));
export const isMissingColumn = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === "42703" || e.code === "PGRST204" || /column .* does not exist|Could not find the .* column/i.test(e.message ?? "")));

export type LoadedModel = { ok: true; doc: ModelDoc; revision: number; saved: boolean } | { ok: false; error: string; setup: boolean };

export async function loadModel(supabase: Supa, projectId: string): Promise<LoadedModel> {
  const { data, error } = await supabase.from("project_models").select("doc,revision").eq("project_id", projectId).maybeSingle();
  if (error) return isMissingTable(error) ? { ok: false, error: MISSING_TABLE_HELP, setup: true } : { ok: false, error: error.message, setup: false };
  if (!data) return { ok: true, doc: emptyModel(), revision: 0, saved: false };
  const parsed = modelSchema.safeParse(data.doc);
  if (!parsed.success) return { ok: false, error: "The saved model could not be read. It was not changed.", setup: false };
  return { ok: true, doc: parsed.data, revision: data.revision as number, saved: true };
}

export async function loadCutRows(supabase: Supa, projectId: string): Promise<{ ok: true; rows: CutRow[]; assemblies: { id: string; name: string; fabrication_type: string; sort_order: number }[] } | { ok: false; error: string }> {
  const [items, asm] = await Promise.all([
    supabase
      .from("cut_list_items")
      .select("id,assembly_id,name,material,quantity,needs_review,review_note,model_key,model_piece_ids,model_synced,sort_order,cut_item_dimensions(id,label,mm,inch),cut_units(id,unit_index,completed_at)")
      .eq("project_id", projectId)
      .order("sort_order")
      .order("created_at"),
    supabase.from("assemblies").select("id,name,fabrication_type,sort_order").eq("project_id", projectId).order("sort_order"),
  ]);
  const err = items.error ?? asm.error;
  if (err) return { ok: false, error: isMissingColumn(err) ? MISSING_TABLE_HELP : err.message };
  const rows: CutRow[] = (items.data ?? []).map((r) => ({
    id: r.id as string,
    model_key: (r.model_key as string | null) ?? null,
    model_piece_ids: (r.model_piece_ids as string[] | null) ?? [],
    name: r.name as string,
    material: (r.material as string | null) ?? null,
    quantity: r.quantity as number,
    assembly_id: r.assembly_id as string,
    needs_review: Boolean(r.needs_review),
    review_note: (r.review_note as string | null) ?? null,
    dims: ((r.cut_item_dimensions ?? []) as { id: string; label: string; mm: number | string | null; inch: number | string | null }[]).map((d) => ({ id: d.id, label: d.label, mm: d.mm === null ? null : Number(d.mm), inch: d.inch === null ? null : Number(d.inch) })),
    doneUnits: ((r.cut_units ?? []) as { completed_at: string | null }[]).filter((u) => u.completed_at).length,
    model_synced: (r.model_synced as CutSynced | null) ?? null,
  }));
  return { ok: true, rows, assemblies: (asm.data ?? []) as { id: string; name: string; fabrication_type: string; sort_order: number }[] };
}

export async function loadPrintRows(supabase: Supa, projectId: string): Promise<{ ok: true; rows: (PrintRow & { model_note: string | null })[] } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("print_parts")
    .select("id,name,quantity,material,completed_at,model_key,model_piece_ids,model_synced,model_note,print_files(id,model_hash)")
    .eq("project_id", projectId)
    .order("sort_order")
    .order("created_at");
  if (error) return { ok: false, error: isMissingColumn(error) ? MISSING_TABLE_HELP : error.message };
  return {
    ok: true,
    rows: (data ?? []).map((r) => ({
      id: r.id as string,
      model_key: (r.model_key as string | null) ?? null,
      model_piece_ids: (r.model_piece_ids as string[] | null) ?? [],
      name: r.name as string,
      quantity: (r.quantity as number | null) ?? null,
      material: (r.material as string | null) ?? null,
      completed: Boolean(r.completed_at),
      model_synced: (r.model_synced as PrintRow["model_synced"]) ?? null,
      model_note: (r.model_note as string | null) ?? null,
      generatedHash: ((r.print_files ?? []) as { model_hash: string | null }[]).find((f) => f.model_hash)?.model_hash ?? null,
    })),
  };
}

// The STL bytes and fingerprint of a printable piece. The server recomputes these, so an uploaded file can be checked
// against what the model says it should be.
export function stlFor(p: Piece) {
  const bytes = stlBinary(pieceTriangles(p));
  return { bytes, size: bytes.byteLength, hash: createHash("sha256").update(bytes).digest("hex").slice(0, 32) };
}
export const stlHashFor = (p: Piece) => stlFor(p).hash;
