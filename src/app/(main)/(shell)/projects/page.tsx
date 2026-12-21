import Link from "next/link";
import NewProject from "@/components/buildlab/NewProject";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { listProjects } from "@/lib/server/build-data";
import { PRESET_LABEL } from "@/lib/build/features";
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
          <div className="grid">
            {projects.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}`} className="card project-card" style={{ textDecoration: "none", color: "inherit" }}>
                <strong>{p.name}</strong>
                <div className="chips">{p.presets.map((x) => <span key={x} className="badge badge-type">{PRESET_LABEL[x]}</span>)}</div>
                <div className="hint">{p.steps === 0 ? "No steps yet" : `${p.done} of ${p.steps} steps done`}</div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
