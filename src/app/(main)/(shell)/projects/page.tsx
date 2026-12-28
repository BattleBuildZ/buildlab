import ProjectBrowser from "@/components/buildlab/ProjectBrowser";
import Link from "next/link";
import { Icon } from "@/components/buildlab/icons";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { listProjects } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Projects" };

export default async function Projects() {
  const projects = await listProjects(await createClient());
  if ("setup" in projects) return <SetupNotice />;
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Projects</h1><p className="hint">Your projects.</p></div><Link className="btn btn-primary" href="/projects/new"><Icon name="plus" size={18} />New project</Link></div>
      {projects.length === 0 ? <p className="empty-inline">No projects yet. Choose New project and tell me what you are building.</p> : <ProjectBrowser projects={projects} workshop />}
    </div>
  );
}
