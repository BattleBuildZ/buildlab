import Link from "next/link";
import { notFound } from "next/navigation";
import StageButtons from "@/components/buildlab/StageButton";
import { MAX_ACTIVE, STAGE_LABEL, isLocked, lockedMessage, stageOf } from "@/lib/projects";
import SetupNotice from "@/components/buildlab/SetupNotice";
import Workshop from "@/components/buildlab/Workshop";
import { UUID, isSetup, loadBuild, resumeStep } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Workshop Mode" };

// Opens on the last unfinished step. Reading this page never creates anything: the build is started by a button.
export default async function WorkshopPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id, { inventory: true });
  if (!b) notFound();
  if (isSetup(b)) return <SetupNotice />;
  if (isLocked(b.project.status)) {
    const { count } = await supabase.from("projects").select("id", { count: "exact", head: true }).eq("status", "in_progress").is("deleted_at", null);
    return (
      <div className="stack" style={{ maxWidth: 560, margin: "40px auto", padding: "0 16px" }}>
        <h1>{b.project.name}</h1>
        <section className="bl-lock" aria-label={`${STAGE_LABEL[stageOf(b.project.status) ?? "backlog"]} project`}><p><b>{STAGE_LABEL[stageOf(b.project.status) ?? "backlog"]}.</b> {lockedMessage(b.project.status)}</p><StageButtons projectId={id} status={b.project.status} full={(count ?? 0) >= MAX_ACTIVE} /></section>
        <p><Link href={`/projects/${id}`}>Back to the project</Link></p>
      </div>
    );
  }
  const wanted = sp.step && b.steps.some((s) => s.id === sp.step) ? sp.step : null;
  // How many cuts the project lists, so Workshop can offer the workbench cut list. Read-only; a failure just hides the count.
  const cuts = await supabase.from("cut_list_items").select("id", { count: "exact", head: true }).eq("project_id", id);
  return <Workshop build={b} initialId={wanted ?? resumeStep(b)?.id ?? b.steps[b.steps.length - 1]?.id ?? null} cutItems={cuts.error ? 0 : cuts.count ?? 0} />;
}
