import Link from "next/link";
import { notFound } from "next/navigation";
import ComponentsTab from "@/components/elec/ComponentsTab";
import HardwareSection from "@/components/project/HardwareSection";
import { loadElecLookups, loadGpioBase } from "@/lib/server/elec-data";
import { loadUnifiedHardware } from "@/lib/server/hardware-data";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Components" };

// Components owns what the project needs: the hardware list, and (for electronics projects) the parts it needs from stock.
// Both are the same working components, reading and writing the same rows, as classic BuildLab.
export default async function Components({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const [hw, settings, ep] = await Promise.all([
    loadUnifiedHardware(supabase, id),
    supabase.from("project_v2_settings").select("presets").eq("project_id", id).maybeSingle(),
    supabase.from("electronics_projects").select("project_id").eq("project_id", id).maybeSingle(),
  ]);
  if (hw.error) return <div className="error" role="alert">Could not load the hardware list: {hw.error}</div>;
  const electronics = Boolean(ep.data) || ((settings.data?.presets ?? []) as string[]).includes("electronics");

  let parts = null;
  if (electronics) {
    const [look, gpio] = await Promise.all([loadElecLookups(supabase, id), loadGpioBase(supabase, id, false)]);
    if (look.error !== null) return <div className="error" role="alert">Could not load this project: {look.error}</div>;
    const connectionsBy = new Map<string, number>();
    for (const r of gpio.rows) if (r.project_component_id) connectionsBy.set(r.project_component_id, (connectionsBy.get(r.project_component_id) ?? 0) + 1);
    parts = (
      <section className="stack" aria-labelledby="elec-parts">
        <div className="section-head">
          <h2 id="elec-parts" style={{ fontSize: 20 }}>Electronics parts needed</h2>
          <Link className="btn" href={`/v2/projects/${id}/components/inventory`}>Component inventory</Link>
        </div>
        <ComponentsTab projectId={id} rows={look.need.map((n) => ({ ...n, connections: connectionsBy.get(n.id) ?? 0 }))} options={look.options} />
      </section>
    );
  }
  return (
    <div className="stack">
      <HardwareSection projectId={id} items={hw.items} parts={hw.parts} modules={hw.modules} />
      {parts}
    </div>
  );
}
