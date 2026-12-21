import Link from "next/link";
import NewProject from "@/components/v2/NewProject";
import SetupNotice from "@/components/v2/SetupNotice";
import { listProjects, writeState } from "@/lib/server/v2-data";
import { PRESET_LABEL } from "@/lib/v2/features";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Projects" };

export default async function V2Projects() {
  const projects = await listProjects(await createClient());
  if ("setup" in projects) return <SetupNotice />;
  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Projects</h1><p className="hint">The same projects as classic BuildLab.</p></div></div>
      <section aria-labelledby="np"><h2 id="np">New project</h2><NewProject canWrite={writeState().allowed} /></section>
      <section className="stack" aria-labelledby="all">
        <h2 id="all">All projects</h2>
        {projects.length === 0 ? <p className="empty-inline">No projects yet. Give one a name above.</p> : (
          <div className="grid">
            {projects.map((p) => (
              <Link key={p.id} href={`/v2/projects/${p.id}`} className="card project-card" style={{ textDecoration: "none", color: "inherit" }}>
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
