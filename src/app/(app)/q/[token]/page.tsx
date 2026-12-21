import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { pickProject, scanDestination, type ScanKind } from "@/lib/v2/scan";
import { v2Enabled } from "@/lib/v2/target";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// QR scan target: resolves a label token to the component or location it was printed for. Printed labels keep working as they are;
// with 2.0 on, the scan opens that item or location inside the Components tab. Sign-in and ownership are checked exactly as before:
// the lookups below run as the signed-in user, so a label for someone else's stock finds nothing.
export default async function ScanPage({ params }: PageProps<"/q/[token]">) {
  const { token } = await params;
  if (!uuid.test(token)) notFound();
  const supabase = await createClient();
  const v2 = v2Enabled();

  const go = async (kind: ScanKind, id: string, componentIds: string[]) => {
    let projectId: string | null = null;
    if (v2) {
      const [used, recent] = await Promise.all([
        componentIds.length ? supabase.from("project_components").select("project_id,projects!inner(updated_at,deleted_at)").in("component_id", componentIds).is("projects.deleted_at", null).order("updated_at", { ascending: false, referencedTable: "projects" }).limit(50) : Promise.resolve({ data: [] as { project_id: string }[] }),
        supabase.from("projects").select("id").is("deleted_at", null).order("updated_at", { ascending: false }).limit(1),
      ]);
      const usedIds = [...(used.data ?? [])].map((r) => r.project_id as string);
      projectId = pickProject(usedIds, (recent.data ?? []).map((r) => r.id as string));
    }
    redirect(scanDestination(kind, id, projectId, v2));
  };

  const { data: comp } = await supabase.from("electronic_components").select("id").eq("qr_token", token).maybeSingle();
  if (comp) await go("item", comp.id as string, [comp.id as string]);
  const { data: loc } = await supabase.from("component_storage_locations").select("id").eq("qr_token", token).maybeSingle();
  if (loc) {
    const inside = await supabase.from("electronic_components").select("id").eq("storage_location_id", loc.id).limit(200);
    await go("location", loc.id as string, (inside.data ?? []).map((c) => c.id as string));
  }
  notFound();
}
