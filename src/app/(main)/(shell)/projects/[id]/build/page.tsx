import { notFound } from "next/navigation";
import BuildEditor from "@/components/buildlab/BuildEditor";
import type { Hist } from "@/components/buildlab/StepEditor";
import { UUID, isSetup, loadBuild, resumeStep } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Build" };

export default async function BuildPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string; new?: string; group?: string; addGroup?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id, { archived: true, inventory: true });
  if (!b || isSetup(b)) return null;
  const selectedId = sp.step && UUID.test(sp.step) ? sp.step : null;
  let history: Hist[] = [];
  if (selectedId) {
    const { data } = await supabase.from("step_revisions").select("revision,reason,created_at").eq("step_id", selectedId).order("revision", { ascending: false }).limit(30);
    history = (data ?? []).map((h) => ({ revision: h.revision, reason: h.reason, at: h.created_at }));
  }
  const { data: as } = await supabase.from("project_assets").select("id,original_filename,mime_type").eq("project_id", id).neq("kind", "print_file").order("created_at", { ascending: false });
  const assets = (as ?? []).map((a) => ({ id: a.id, name: a.original_filename, mime: a.mime_type }));
  return <BuildEditor build={b} assets={assets} history={history} selectedId={selectedId} newMode={sp.new === "1"} groupId={sp.group ?? null} addGroup={sp.addGroup === "1"} nextId={resumeStep({ ...b, steps: b.steps.filter((s) => !s.archived) })?.id ?? null} />;
}
