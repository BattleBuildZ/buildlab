import type { AttachedDesign } from "@/components/project/DesignsSection";
import type { FabricationType } from "@/lib/fabrication";
import type { Assembly, CutItem, PrintPart } from "@/lib/project-types";
import type { createClient } from "@/lib/supabase/server";

// Everything the Design tab shows: the cut list, the print parts, the attached 3D designs and which rows came from a design.
type Db = Awaited<ReturnType<typeof createClient>>;

export type DesignInfo = { designPartIds: string[]; notes: Record<string, string>; generatedFileIds: string[] };
export type DesignTabData = { assemblies: Assembly[]; cutItems: CutItem[]; printParts: PrintPart[]; designInfo: DesignInfo | undefined; designs: AttachedDesign[] | null; hasPrinting: boolean };

export async function loadDesignTab(supabase: Db, id: string): Promise<{ error: string } | ({ error: null } & DesignTabData)> {
  const [asm, cut, pp] = await Promise.all([
    supabase.from("assemblies").select("id,name,fabrication_type,sort_order").eq("project_id", id).order("sort_order"),
    supabase
      .from("cut_list_items")
      .select("id,assembly_id,name,material,quantity,fabrication_note,product_url,needs_review,review_note,sort_order,cut_item_dimensions(id,label,mm,inch,sort_order),cut_units(id,unit_index,completed_at)")
      .eq("project_id", id)
      .order("sort_order")
      .order("created_at"),
    supabase
      .from("print_parts")
      .select("id,name,quantity,material,infill,supports,orientation,notes,completed_at,sort_order,print_files(id,kind,url,asset_id,filename,project_assets(id,size_bytes)),print_part_cut_items(cut_list_item_id)")
      .eq("project_id", id)
      .order("sort_order")
      .order("created_at"),
  ]);
  const failed = [asm, cut, pp].find((r) => r.error);
  if (failed?.error) return { error: failed.error.message };

  // Print files generated from a design (the STL a design wrote, as opposed to one uploaded by hand).
  const mf = await supabase.from("print_files").select("id,print_parts!inner(project_id)").eq("print_parts.project_id", id).not("model_hash", "is", null);
  // Designs attached from the 3D Designs tool, and the print parts they made. Also tolerant: before migration 0005 they do not exist.
  const [ds, dp] = await Promise.all([
    supabase.from("designs").select("id,name,updated_at").eq("project_id", id).order("updated_at", { ascending: false }),
    supabase.from("print_parts").select("id,design_id,design_note").eq("project_id", id).or("design_id.not.is.null,design_note.not.is.null"),
  ]);
  const designs: AttachedDesign[] | null = ds.error ? null : (ds.data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, updated: r.updated_at as string }));
  const designParts = dp.error ? [] : (dp.data ?? []);
  const designInfo: DesignInfo | undefined = dp.error
    ? undefined
    : {
        designPartIds: designParts.filter((r) => r.design_id).map((r) => r.id as string),
        notes: Object.fromEntries(designParts.filter((r) => r.design_note).map((r) => [r.id as string, r.design_note as string])),
        generatedFileIds: mf.error ? [] : (mf.data ?? []).map((r) => r.id as string),
      };
  const assemblies = (asm.data ?? []) as Assembly[];
  return {
    error: null,
    assemblies,
    cutItems: (cut.data ?? []) as unknown as CutItem[],
    printParts: (pp.data ?? []) as unknown as PrintPart[],
    designInfo,
    designs,
    hasPrinting: assemblies.some((a) => (a.fabrication_type as FabricationType) === "3d_printing"),
  };
}
