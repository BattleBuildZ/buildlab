import Link from "next/link";
import SetupNotice from "@/components/v2/SetupNotice";
import { Meter } from "@/components/project/ui";
import { listProjects } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Home" };

export default async function V2Home() {
  const supabase = await createClient();
  const projects = await listProjects(supabase);
  if ("setup" in projects) return <SetupNotice />;
  const going = projects.filter((p) => p.steps > 0 && p.done < p.steps && p.status !== "archived");
  const blocked = await supabase.from("step_results").select("project_id,step_id,blocked_reason,build_steps(title),projects(name)").eq("status", "blocked").limit(10);
  const rows = (blocked.data ?? []) as unknown as { project_id: string; step_id: string; blocked_reason: string | null; build_steps: { title: string } | null; projects: { name: string } | null }[];
  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Home</h1><p className="hint">Pick up where you left off.</p></div><Link className="btn btn-primary" href="/v2/projects">New project</Link></div>
      <section className="stack" aria-labelledby="cont">
        <h2 id="cont">Continue building</h2>
        {going.length === 0 ? <p className="empty-inline">Nothing in progress. Open a project and add its first step.</p> : (
          <div className="grid">
            {going.slice(0, 6).map((p) => (
              <div key={p.id} className="card stack">
                <div><strong>{p.name}</strong><div className="hint">Next: {p.next}</div></div>
                <Meter done={p.done} total={p.steps} label={`${p.name} progress`} />
                <div className="hint">{p.done} of {p.steps} steps done</div>
                <Link className="btn btn-primary" href={`/v2/projects/${p.id}/workshop`}>Resume in Workshop Mode</Link>
              </div>
            ))}
          </div>
        )}
      </section>
      {rows.length > 0 && (
        <section className="stack" aria-labelledby="blk">
          <h2 id="blk">Blocked</h2>
          <ul className="file-list">
            {rows.map((r) => <li key={r.step_id} className="file-item"><div><strong>{r.build_steps?.title}</strong><div className="hint">{r.projects?.name}: {r.blocked_reason}</div></div><Link className="btn btn-sm" href={`/v2/projects/${r.project_id}/workshop?step=${r.step_id}`}>Open</Link></li>)}
          </ul>
        </section>
      )}
      <section className="stack" aria-labelledby="rec">
        <h2 id="rec">Recent projects</h2>
        {projects.length === 0 ? <p className="empty-inline">No projects yet.</p> : (
          <ul className="file-list">
            {projects.slice(0, 8).map((p) => <li key={p.id} className="file-item"><div><Link href={`/v2/projects/${p.id}`}><strong>{p.name}</strong></Link><div className="hint">{p.done} of {p.steps} steps done</div></div></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
