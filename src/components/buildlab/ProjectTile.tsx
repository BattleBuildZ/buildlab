import Link from "next/link";
import { Meter } from "@/components/project/ui";
import { PRESET_LABEL } from "@/lib/build/features";
import type { ProjectRow } from "@/lib/server/build-data";
import { Icon, projectLook } from "./icons";

// A project as a tile: icon, name, progress and the next step. The whole tile opens the project; Workshop Mode is its own button.
export default function ProjectTile({ p, workshop }: { p: ProjectRow; workshop?: boolean }) {
  const look = projectLook(p.name, p.presets);
  const left = p.steps > 0 && p.done < p.steps;
  return (
    <article className="bl-ptile bl-ptile-card">
      <div className="bl-ptile-top">
        <span className="bl-badge" style={{ background: look.tint }}><Icon name={look.icon} /></span>
        <h3><Link href={`/projects/${p.id}`} className="card-link bl-tile-link">{p.name}</Link></h3>
      </div>
      {p.presets.length > 0 && <div className="chips">{p.presets.map((x) => <span key={x} className="badge badge-type">{PRESET_LABEL[x]}</span>)}</div>}
      <Meter done={p.done} total={p.steps} label={`${p.name} progress`} />
      <div className="hint">{p.done} of {p.steps} steps done</div>
      {left && p.next ? <p className="next">Next: <b>{p.next}</b></p> : p.steps === 0 ? <p className="next">No steps yet</p> : <p className="next">All steps done</p>}
      {workshop && left && <div className="card-actions"><Link className="btn btn-primary btn-sm" href={`/projects/${p.id}/workshop`}><Icon name="play" size={16} />Resume in Workshop Mode</Link></div>}
    </article>
  );
}
