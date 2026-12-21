import type { ModuleRef, PartView } from "@/components/modules/Hardware";
import type { Hardware } from "@/lib/project-types";
import { loadModules, loadParts } from "@/lib/server/modules-data";
import type { createClient } from "@/lib/supabase/server";

// The project's hardware and fasteners list. One reader for classic BuildLab and the 2.0 Components tab.
type Db = Awaited<ReturnType<typeof createClient>>;
const COLS = "id,name,quantity_required,quantity_acquired,notes,product_url,is_ready,sort_order";

export async function loadHardware(supabase: Db, projectId: string): Promise<{ data: Hardware[]; error: { message: string } | null }> {
  const q = (cols: string) => supabase.from("hardware_items").select(cols).eq("project_id", projectId).order("sort_order").order("created_at");
  const first = await q(`${COLS},unit_price,component_id`);
  // Before migration 0009 there is no unit_price column: read the hardware without it rather than breaking the page.
  const r = first.error && (first.error.code === "42703" || /unit_price|component_id/i.test(first.error.message)) ? await q(COLS) : first;
  return { data: (r.data ?? []) as unknown as Hardware[], error: r.error ? { message: r.error.message } : null };
}

// The one hardware list: project hardware lines plus Smart Workbench parts (with the modules that use them). Both are read as they are
// stored; the parts side is simply empty for a project that has none, or before migration 0010.
export async function loadUnifiedHardware(supabase: Db, projectId: string): Promise<{ error: string | null; items: Hardware[]; parts: PartView[]; modules: ModuleRef[] }> {
  const [hw, mods, parts] = await Promise.all([loadHardware(supabase, projectId), loadModules(supabase, projectId), loadParts(supabase, projectId)]);
  if (hw.error) return { error: hw.error.message, items: [], parts: [], modules: [] };
  if ((!mods.ok && !mods.setup) || (!parts.ok && !parts.setup)) return { error: (!mods.ok ? mods.error : !parts.ok ? parts.error : null), items: hw.data, parts: [], modules: [] };
  return { error: null, items: hw.data, parts: parts.ok ? parts.data : [], modules: mods.ok ? mods.data.map(({ id, key, name }) => ({ id, key, name })) : [] };
}
