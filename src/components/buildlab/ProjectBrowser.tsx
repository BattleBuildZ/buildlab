"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Meter } from "@/components/project/ui";
import { PRESETS, PRESET_LABEL, type Preset } from "@/lib/build/features";
import { MAX_ACTIVE, STAGES, STAGE_LABEL, activeCount, filterProjects, stageOf, type Stage } from "@/lib/projects";
import type { ProjectRow } from "@/lib/server/build-data";
import { Icon, projectLook } from "./icons";
import StageButtons from "./StageButton";

// Projects in three groups: In Progress (at most three), Planning and Completed, with search and filters.
export default function ProjectBrowser({ projects, workshop }: { projects: ProjectRow[]; workshop?: boolean }) {
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<Stage | "all">("all");
  const [type, setType] = useState("all");
  const shown = useMemo(() => filterProjects(projects, { q, stage, type }, (p) => PRESET_LABEL[p as Preset] ?? p), [projects, q, stage, type]);
  const slots = activeCount(projects);
  const full = slots >= MAX_ACTIVE;
  const filtering = q.trim() !== "" || stage !== "all" || type !== "all";
  return (
    <div className="stack">
      <div className="bl-filters" role="search">
        <div className="field bl-grow">
          <label htmlFor="pf-q">Search projects</label>
          <input id="pf-q" className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or project type" autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="pf-s">Status</label>
          <select id="pf-s" className="select" value={stage} onChange={(e) => setStage(e.target.value as Stage | "all")}>
            <option value="all">All</option>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pf-t">Project type</label>
          <select id="pf-t" className="select" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            {PRESETS.map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
          </select>
        </div>
        {filtering && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setQ(""); setStage("all"); setType("all"); }}>Clear</button>}
      </div>
      {STAGES.map((s) => {
        const rows = shown.filter((p) => stageOf(p.status) === s);
        if (stage !== "all" && stage !== s) return null;
        return (
          <section key={s} className="stack" aria-labelledby={`pf-h-${s}`}>
            <h2 id={`pf-h-${s}`}>{STAGE_LABEL[s]} <span className={`bl-count${s === "active" && full ? " bl-count-full" : ""}`}>{s === "active" ? `${slots} of ${MAX_ACTIVE} active` : rows.length}</span></h2>
            {rows.length === 0
              ? <p className="empty-inline">{filtering ? `No ${STAGE_LABEL[s].toLowerCase()} projects match.` : s === "active" ? "Nothing active. Start a Planning project to begin building." : s === "backlog" ? "Nothing in Planning. New projects start here." : "Nothing completed yet."}</p>
              : <div className="bl-tiles">{rows.map((p) => <Tile key={p.id} p={p} full={full} workshop={workshop} />)}</div>}
          </section>
        );
      })}
    </div>
  );
}

function Tile({ p, full, workshop }: { p: ProjectRow; full: boolean; workshop?: boolean }) {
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
      {workshop && p.status === "in_progress" && left && <div className="card-actions"><Link className="btn btn-primary btn-sm" href={`/projects/${p.id}/workshop`}><Icon name="play" size={16} />Resume in Workshop Mode</Link></div>}
      <StageButtons projectId={p.id} status={p.status} full={full} small />
    </article>
  );
}
