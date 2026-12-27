import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectTabs } from "@/components/buildlab/Nav";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { Meter } from "@/components/project/ui";
import { Icon } from "@/components/buildlab/icons";
import StatusMenu from "@/components/buildlab/StatusMenu";
import AskAssistant from "@/components/buildlab/workspace/AskAssistant";
import ProjectBody from "@/components/buildlab/workspace/ProjectBody";
import { aiFlag } from "@/lib/ai/providers";
import { MAX_ACTIVE, isLocked, lockedMessage, stageOf, STAGE_LABEL } from "@/lib/projects";
import { UUID, isSetup, loadBuild, progressOf } from "@/lib/server/build-data";
import { tabsFor } from "@/lib/build/features";
import { createClient } from "@/lib/supabase/server";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id);
  if (!b) notFound();
  if (isSetup(b)) return <SetupNotice />;
  const { count: activeNow } = await supabase.from("projects").select("id", { count: "exact", head: true }).eq("status", "in_progress").is("deleted_at", null);
  const full = (activeNow ?? 0) >= MAX_ACTIVE;
  const { total, done, pct } = progressOf(b);
  return (
    <div className="bl-project">
      <div className="bl-heading">
        <p className="bl-title" aria-label="Project">{b.project.name}</p>
        <StatusMenu projectId={id} status={b.project.status} full={full} />
        <div className="bl-progress">
          <div className="bl-progress-text"><span>{done} of {total} steps done</span><span>{pct}%</span></div>
          <Meter done={pct} total={100} label={`${b.project.name} progress`} />
        </div>
        <Link href={`/projects/${id}#settings`} className="bl-gear" aria-label="Project settings"><Icon name="settings" /></Link>
      </div>
      <div className="bl-tabrow">
        <ProjectTabs projectId={id} tabs={tabsFor(b.project.features)} />
        {aiFlag() && <AskAssistant projectId={id} />}
      </div>
      {isLocked(b.project.status) && (
        <section className="bl-lock" aria-label={`${STAGE_LABEL[stageOf(b.project.status) ?? "backlog"]} project`}>
          <p><b>{STAGE_LABEL[stageOf(b.project.status) ?? "backlog"]}.</b> {lockedMessage(b.project.status)} Use the status menu next to the project name to {b.project.status === "completed" ? "reopen" : "start"} it.</p>
        </section>
      )}
      <ProjectBody>{children}</ProjectBody>
    </div>
  );
}
