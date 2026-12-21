import ProjectTile from "@/components/buildlab/ProjectTile";
import NewProject from "@/components/buildlab/NewProject";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { listProjects } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Projects" };

export default async function Projects() {
  const projects = await listProjects(await createClient());
  if ("setup" in projects) return <SetupNotice />;
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Projects</h1><p className="hint">Your projects.</p></div></div>
      <section aria-labelledby="np"><h2 id="np">New project</h2><NewProject /></section>
      <section className="stack" aria-labelledby="all">
        <h2 id="all">All projects</h2>
        {projects.length === 0 ? <p className="empty-inline">No projects yet. Give one a name above.</p> : (
          <div className="bl-tiles">{projects.map((p) => <ProjectTile key={p.id} p={p} workshop />)}</div>
        )}
      </section>
    </div>
  );
}
