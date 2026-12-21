import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectTabs } from "@/components/v2/Nav";
import SetupNotice from "@/components/v2/SetupNotice";
import { UUID, isSetup, loadBuild } from "@/lib/server/v2-data";
import { tabsFor } from "@/lib/v2/features";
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
        <div className="crumbs"><Link href="/v2/projects">Projects</Link> / {b.project.name}</div>
        <ProjectTabs projectId={id} tabs={tabsFor(b.project.features)} />
      </div>
      {children}
    </div>
  );
}
