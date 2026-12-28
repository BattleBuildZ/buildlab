import Link from "next/link";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { ActiveBuilds, PlanningPreview } from "@/components/buildlab/ActiveBuilds";
import { Icon } from "@/components/buildlab/icons";
import { aiFlag } from "@/lib/ai/providers";
import { listProjects } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Home" };

export default async function Home() {
  const supabase = await createClient();
  const projects = await listProjects(supabase);
  if ("setup" in projects) return <SetupNotice />;
  const blocked = await supabase.from("step_results").select("project_id,step_id,blocked_reason,build_steps(title),projects(name)").eq("status", "blocked").limit(10);
  const rows = (blocked.data ?? []) as unknown as { project_id: string; step_id: string; blocked_reason: string | null; build_steps: { title: string } | null; projects: { name: string } | null }[];
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Home</h1><p className="hint">Finish what you started. Up to three projects can be active at a time.</p></div><Link className="btn btn-primary" href="/projects/new"><Icon name="plus" size={18} />New project</Link></div>
      <ActiveBuilds projects={projects} assistant={aiFlag()} />
      {rows.length > 0 && (
        <section className="stack" aria-labelledby="blk">
          <h2 id="blk">Blocked</h2>
          <ul className="file-list">
            {rows.map((r) => <li key={r.step_id} className="file-item"><div><strong>{r.build_steps?.title}</strong><div className="hint">{r.projects?.name}: {r.blocked_reason}</div></div><Link className="btn btn-sm" href={`/projects/${r.project_id}/workshop?step=${r.step_id}`}>Open</Link></li>)}
          </ul>
        </section>
      )}
      <PlanningPreview projects={projects} activeCount={projects.filter((p) => p.status === "in_progress").length} />
      <p><Link href="/projects">Search all projects, including Completed</Link></p>
    </div>
  );
}
