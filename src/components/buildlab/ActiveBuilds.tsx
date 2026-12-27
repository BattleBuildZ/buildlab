import Link from "next/link";
import { Meter } from "@/components/project/ui";
import { assistantHref } from "@/lib/ai/assistant-route";
import { PRESET_LABEL } from "@/lib/build/features";
import { MAX_ACTIVE } from "@/lib/projects";
import type { ProjectRow } from "@/lib/server/build-data";
import { Icon, projectLook } from "./icons";
import { StartProjectButton } from "./StartProjectDialog";

// Home, top of the page: the projects being built right now (never more than three) and the next thing to do in each.
export function ActiveBuilds({ projects, assistant }: { projects: ProjectRow[]; assistant: boolean }) {
  const active = projects.filter((p) => p.status === "in_progress");
  return (
    <section className="stack" aria-labelledby="ab-h">
      <h2 id="ab-h" className="ab-head">Active builds <span className={`bl-count${active.length >= MAX_ACTIVE ? " bl-count-full" : ""}`} data-testid="active-count">{active.length}/{MAX_ACTIVE}</span></h2>
      {active.length === 0
        ? <p className="empty-inline">Nothing is being built yet. Start a Planning project below when you are ready.</p>
        : (
          <div className="bl-tiles">
            {active.map((p) => {
              const look = projectLook(p.name, p.presets);
              const left = p.steps > 0 && p.done < p.steps;
              return (
                <article key={p.id} className="bl-ptile bl-ptile-card ab-tile" data-testid="active-tile">
                  <div className="bl-ptile-top">
                    <span className="bl-badge" style={{ background: look.tint }}><Icon name={look.icon} /></span>
                    <h3><Link href={`/projects/${p.id}`} className="card-link bl-tile-link">{p.name}</Link></h3>
                  </div>
                  {p.presets.length > 0 && <div className="chips">{p.presets.map((x) => <span key={x} className="badge badge-type">{PRESET_LABEL[x]}</span>)}</div>}
                  <Meter done={p.done} total={p.steps} label={`${p.name} progress`} />
                  <div className="hint">{p.done} of {p.steps} steps done</div>
                  {left && p.next ? <p className="next">Current step: <b>{p.next}</b></p> : p.steps === 0 ? <p className="next">No steps yet</p> : <p className="next">All steps done. Mark the project completed when you are finished.</p>}
                  {left && p.after && <p className="hint">Up next: {p.after}</p>}
                  <div className="card-actions">
                    <Link className="btn btn-primary btn-sm" href={left ? `/projects/${p.id}/workshop` : `/projects/${p.id}`}><Icon name="play" size={16} />Continue Build</Link>
                    {assistant && <Link className="btn btn-sm" href={assistantHref(p.id, { from: "/" })}>Assistant</Link>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
    </section>
  );
}

// Home: the most recently touched Planning projects. The full searchable list lives on the Projects page.
export function PlanningPreview({ projects, activeCount }: { projects: ProjectRow[]; activeCount: number }) {
  const planning = projects.filter((p) => p.status === "planning");
  const shown = planning.slice(0, 6);
  const room = activeCount < MAX_ACTIVE;
  return (
    <section className="stack" aria-labelledby="pl-h">
      <h2 id="pl-h">Planning <span className="bl-count">{planning.length}</span></h2>
      {planning.length === 0
        ? <p className="empty-inline">No projects in Planning. Start a new one from the Projects page.</p>
        : (
          <ul className="file-list" data-testid="planning-list">
            {shown.map((p) => (
              <li key={p.id} className="file-item">
                <div><strong><Link href={`/projects/${p.id}`} className="card-link">{p.name}</Link></strong><div className="hint">{p.steps} steps · updated {new Date(p.updatedAt).toLocaleDateString()}</div></div>
                <div className="card-actions">
                  <Link className="btn btn-sm" href={`/projects/${p.id}`}>Continue Planning</Link>
                  {room && <StartProjectButton projectId={p.id} small primary={false} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      {planning.length > shown.length && <p><Link href="/projects">All {planning.length} Planning projects</Link></p>}
    </section>
  );
}
