import type { Hardware } from "@/lib/project-types";
import type { createClient } from "@/lib/supabase/server";

// The project's hardware and fasteners list. One reader for classic BuildLab and the 2.0 Components tab.
type Db = Awaited<ReturnType<typeof createClient>>;
const COLS = "id,name,quantity_required,quantity_acquired,notes,product_url,is_ready,sort_order";

export async function loadHardware(supabase: Db, projectId: string): Promise<{ data: Hardware[]; error: { message: string } | null }> {
  const q = (cols: string) => supabase.from("hardware_items").select(cols).eq("project_id", projectId).order("sort_order").order("created_at");
  const first = await q(`${COLS},unit_price`);
  // Before migration 0009 there is no unit_price column: read the hardware without it rather than breaking the page.
  const r = first.error && (first.error.code === "42703" || /unit_price/i.test(first.error.message)) ? await q(COLS) : first;
  return { data: (r.data ?? []) as unknown as Hardware[], error: r.error ? { message: r.error.message } : null };
}
