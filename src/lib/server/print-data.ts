// Reads shared by the CSV export and the printable cut sheet / build instructions pages. Not a "use server" module.
import type { CsvCutRow } from "@/lib/design/cutcsv";
import type { Supa } from "./assets";

export type SheetCutRow = CsvCutRow & { id: string; assemblyId: string; sort: number };
export type SheetAssembly = { id: string; name: string; fabrication_type: string; sort_order: number };

export async function loadProjectName(supabase: Supa, projectId: string) {
  const { data } = await supabase.from("projects").select("id,name,description,type").eq("id", projectId).is("deleted_at", null).maybeSingle();
  return data as { id: string; name: string; description: string | null; type: string } | null;
}

export async function loadCutSheet(supabase: Supa, projectId: string): Promise<{ ok: true; assemblies: SheetAssembly[]; rows: SheetCutRow[] } | { ok: false; error: string }> {
  const [asm, items] = await Promise.all([
    supabase.from("assemblies").select("id,name,fabrication_type,sort_order").eq("project_id", projectId).order("sort_order"),
    supabase
      .from("cut_list_items")
      .select("id,assembly_id,name,material,quantity,fabrication_note,needs_review,review_note,sort_order,cut_item_dimensions(label,mm,inch,sort_order),cut_units(completed_at)")
      .eq("project_id", projectId)
      .order("sort_order")
      .order("created_at"),
  ]);
  const err = asm.error ?? items.error;
  if (err) return { ok: false, error: err.message };
  const assemblies = (asm.data ?? []) as SheetAssembly[];
  const nameOf = new Map(assemblies.map((a) => [a.id, a.name]));
  const rows: SheetCutRow[] = (items.data ?? []).map((r) => {
    const dims = ([...(r.cut_item_dimensions ?? [])] as { label: string; mm: number | string | null; inch: number | string | null; sort_order: number }[]).sort((a, b) => a.sort_order - b.sort_order);
    return {
      id: r.id as string,
      assemblyId: r.assembly_id as string,
      sort: r.sort_order as number,
      name: r.name as string,
      material: (r.material as string | null) ?? null,
      group: nameOf.get(r.assembly_id as string) ?? "",
      quantity: r.quantity as number,
      done: ((r.cut_units ?? []) as { completed_at: string | null }[]).filter((u) => u.completed_at).length,
      fabrication_note: (r.fabrication_note as string | null) ?? null,
      needs_review: Boolean(r.needs_review),
      review_note: (r.review_note as string | null) ?? null,
      dims: dims.map((d) => ({ label: d.label, mm: d.mm, inch: d.inch })),
    };
  });
  // Same order the project page uses: group order, then the row order within the group.
  const order = new Map(assemblies.map((a, i) => [a.id, i]));
  rows.sort((a, b) => (order.get(a.assemblyId) ?? 0) - (order.get(b.assemblyId) ?? 0) || a.sort - b.sort);
  return { ok: true, assemblies, rows };
}

export const safeFile = (s: string) => (s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project");
