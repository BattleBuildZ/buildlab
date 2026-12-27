import Link from "next/link";
import { notFound } from "next/navigation";
import ModeSwitch from "@/components/buildlab/ModeSwitch";
import ProjectRail, { type RailData } from "@/components/buildlab/ProjectRail";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { Meter } from "@/components/project/ui";
import { Icon } from "@/components/buildlab/icons";
import StatusMenu from "@/components/buildlab/StatusMenu";
import ProjectBody from "@/components/buildlab/workspace/ProjectBody";
import { aiFlag } from "@/lib/ai/providers";
import { MAX_ACTIVE, isLocked, lockedMessage, stageOf, STAGE_LABEL } from "@/lib/projects";
import { UUID, isSetup, loadBuild, progressOf } from "@/lib/server/build-data";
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
  const feat = (f: "design" | "components" | "wiring" | "code" | "testing") => b.project.features.includes(f);
  const designs = feat("design") ? await supabase.from("designs").select("id,name").eq("project_id", id).order("updated_at", { ascending: false }).limit(30) : null;
  const live = b.steps.filter((s) => !s.archived);
  const isDone = (sid: string, v1: boolean) => v1 || ["done", "skipped"].includes(b.results[sid]?.status ?? "");
  const named = b.groups.slice().sort((x, y) => x.sortOrder - y.sortOrder);
  const rail: RailData = {
    projectId: id,
    status: b.project.status,
    show: { design: feat("design"), components: feat("components"), wiring: feat("wiring"), code: feat("code"), testing: feat("testing") },
    groups: [
      ...(live.some((s) => !s.groupId || !named.some((g) => g.id === s.groupId)) ? [{ id: "none", name: named.length ? "Other steps" : "", steps: live.filter((s) => !s.groupId || !named.some((g) => g.id === s.groupId)).map((s) => ({ id: s.id, title: s.title, done: isDone(s.id, s.completedInV1), optional: s.optional })) }] : []),
      ...named.map((g) => ({ id: g.id, name: g.name, steps: live.filter((s) => s.groupId === g.id).map((s) => ({ id: s.id, title: s.title, done: isDone(s.id, s.completedInV1), optional: s.optional })) })),
    ],
    designs: (designs?.data ?? []).map((d) => ({ id: d.id as string, name: d.name as string })),
    code: b.resources.filter((r) => r.kind === "code" && !r.archived).map((r) => ({ id: r.id, title: r.path || r.title })),
  };
  return (
    <div className="bl-project">
      <div className="bl-heading">
        <Link href="/projects" className="bl-back" aria-label="Back to Projects"><Icon name="chevron" size={16} /><span>Projects</span></Link>
        <p className="bl-title" aria-label="Project">{b.project.name}</p>
        <StatusMenu projectId={id} status={b.project.status} full={full} />
        <div className="bl-progress">
          <div className="bl-progress-text"><span>{done} of {total} steps done</span><span>{pct}%</span></div>
          <Meter done={pct} total={100} label={`${b.project.name} progress`} />
        </div>
        {aiFlag() && <ModeSwitch projectId={id} active="project" />}
        <Link href={`/projects/${id}#settings`} className="bl-gear" aria-label="Project settings"><Icon name="settings" /></Link>
      </div>
      {isLocked(b.project.status) && (
        <section className="bl-lock" aria-label={`${STAGE_LABEL[stageOf(b.project.status) ?? "backlog"]} project`}>
          <p><b>{STAGE_LABEL[stageOf(b.project.status) ?? "backlog"]}.</b> {lockedMessage(b.project.status)} Use the status menu next to the project name to {b.project.status === "completed" ? "reopen" : "start"} it.</p>
        </section>
      )}
      <div className="pm">
        <ProjectRail data={rail} />
        <div className="pm-main"><ProjectBody>{children}</ProjectBody></div>
      </div>
    </div>
  );
}
