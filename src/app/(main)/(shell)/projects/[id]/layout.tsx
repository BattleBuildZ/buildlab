import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectTabs } from "@/components/buildlab/Nav";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { UUID, isSetup, loadBuild } from "@/lib/server/build-data";
import { tabsFor } from "@/lib/build/features";
import { createClient } from "@/lib/supabase/server";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const b = await loadBuild(await createClient(), id);
  if (!b) notFound();
  if (isSetup(b)) return <SetupNotice />;
  return (
    <div className="stack">
      <div>
        <div className="crumbs"><Link href="/projects">Projects</Link> / {b.project.name}</div>
        <ProjectTabs projectId={id} tabs={tabsFor(b.project.features)} />
      </div>
      {children}
    </div>
  );
}
