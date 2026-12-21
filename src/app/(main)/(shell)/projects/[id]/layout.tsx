import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectTabs } from "@/components/buildlab/Nav";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { Meter } from "@/components/project/ui";
import { Icon } from "@/components/buildlab/icons";
import { UUID, isSetup, loadBuild, progressOf } from "@/lib/server/build-data";
import { tabsFor } from "@/lib/build/features";
import { createClient } from "@/lib/supabase/server";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const b = await loadBuild(await createClient(), id);
  if (!b) notFound();
  if (isSetup(b)) return <SetupNotice />;
  const { total, done } = progressOf(b);
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="bl-project">
      <div className="bl-heading">
        <p className="bl-title" aria-label="Project">{b.project.name}</p>
        <div className="bl-progress">
          <div className="bl-progress-text"><span>{done} of {total} steps done</span><span>{pct}%</span></div>
          <Meter done={done} total={total} label={`${b.project.name} progress`} />
        </div>
        <Link href={`/projects/${id}#settings`} className="bl-gear" aria-label="Project settings"><Icon name="settings" /></Link>
      </div>
      <ProjectTabs projectId={id} tabs={tabsFor(b.project.features)} />
      <div className="stack">{children}</div>
    </div>
  );
}
