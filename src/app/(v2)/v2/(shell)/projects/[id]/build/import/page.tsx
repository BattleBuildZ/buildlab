import { notFound } from "next/navigation";
import ImportWizard, { type LogRow } from "@/components/v2/ImportWizard";
import { UUID, isSetup, loadBuild, writeState } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Import a guide" };

export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id);
  if (!b || isSetup(b)) return null;
  const { data } = await supabase.from("import_batches").select("id,source_key,source_kind,status,created_at,summary").eq("project_id", id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(15);
  const log: LogRow[] = (data ?? []).map((l) => ({ id: l.id, sourceKey: l.source_key, kind: l.source_kind, status: l.status, at: l.created_at, summary: (l.summary ?? {}) as Record<string, number> }));
  return <ImportWizard projectId={id} steps={b.steps.map((s) => ({ id: s.id, title: s.title }))} log={log} canWrite={writeState().allowed} />;
}
