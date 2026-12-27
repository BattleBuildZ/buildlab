import Link from "next/link";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { Meter } from "@/components/project/ui";
import { listProjects } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Workshop" };

export default async function WorkshopList() {
  const projects = await listProjects(await createClient());
  if ("setup" in projects) return <SetupNotice />;
  const withSteps = projects.filter((p) => p.steps > 0 && p.status !== "archived");
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Workshop</h1><p className="hint">Pick a project and carry on from the last step you were on.</p></div></div>
      {withSteps.length === 0 ? <p className="empty-inline">No project has steps yet. Add steps in a project&apos;s Build tab.</p> : (
        <div className="grid">
          {withSteps.map((p) => (
            <div key={p.id} className="card stack">
              <strong>{p.name}</strong>
              <Meter done={p.done} total={p.steps} label={`${p.name} progress`} />
              <span className="hint">{p.done === p.steps ? "All steps done" : `${p.done} of ${p.steps} done · next: ${p.next}`}</span>
              {p.status === "planning"
                ? <><span className="hint">Planning: start the project to use Workshop Mode.</span><Link className="btn" href={`/projects/${p.id}`}>Open project</Link></>
                : <Link className="btn btn-primary" href={`/projects/${p.id}/workshop`}>{p.done === 0 ? "Start" : p.done === p.steps ? "Review" : "Resume"}</Link>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
