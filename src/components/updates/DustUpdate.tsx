"use client";

import Link from "next/link";
import { useState } from "react";
import { applyDustUpdate } from "@/app/(app)/projects/[id]/updates/actions";
import { changes } from "@/lib/updates/reconcile";
import type { ApplyReport, PlanView } from "@/lib/updates/plan-types";
import { ErrorLine, useRun } from "../project/ui";

export default function DustUpdate({ view }: { view: PlanView }) {
  const { pending, error, run } = useRun();
  const [off, setOff] = useState<Set<string>>(new Set());
  const [report, setReport] = useState<ApplyReport | null>(null);
  const toggle = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const base = `/projects/${view.projectId}`;
  const nothing = view.willChange === 0;
  return (
    <div className="stack">
      {report ? (
        <section className="card section" aria-labelledby="done-h" role="status">
          <h2 id="done-h">Update applied</h2>
          <p>{report.created} created, {report.updated} updated, {report.adopted} matched to rows you already had, {report.kept} left alone because you edited them, {report.archived} archived, {report.setAside} set aside.</p>
          {report.lines.length ? <ul>{report.lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}
          <div className="row"><Link className="btn btn-primary" href={`${base}/hardware`}>Master hardware list</Link><Link className="btn" href={`${base}/review`}>Review list</Link><Link className="btn" href={`${base}/modules`}>Modules</Link><Link className="btn" href={`${base}/sequence`}>Build sequence</Link></div>
        </section>
      ) : null}

      <section className="card section" aria-labelledby="mod-h">
        <h2 id="mod-h">Routes and modules</h2>
        <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {view.modules.map((m) => <li key={m.scope}><b>{m.name}</b> <span className="hint">{m.op === "exists" ? "already in the project" : m.op === "match" ? `uses your module “${m.found}”` : "will be created"}</span></li>)}
        </ul>
        <p className="hint">Router and General Hose stay inactive. Nothing is deleted.</p>
      </section>

      <section className="card section" aria-labelledby="chg-h">
        <h2 id="chg-h">What will change</h2>
        <div className="table-wrap table-scroll"><table className="table">
          <thead><tr><th>Records</th><th>New</th><th>Updated</th><th>Matched</th><th>Your edit kept</th><th>Already current</th></tr></thead>
          <tbody>{view.entities.map((e) => <tr key={e.id}><th scope="row">{e.label}</th><td>{e.tally.create}</td><td>{e.tally.update}</td><td>{e.tally.adopt}</td><td>{e.tally.keep}</td><td>{e.tally.same}</td></tr>)}</tbody>
        </table></div>
        {view.entities.flatMap((e) => e.kept.map((k) => <p key={`${e.id}-${k.label}`} className="hint">Kept your edit to “{k.label}” ({k.fields.join(", ") || "values"}).</p>))}
        {view.entities.flatMap((e) => e.filled.filter((f) => f.fields.length || f.kept.length).map((f) => <p key={`${e.id}-f-${f.label}`} className="hint">Matched “{f.label}”: {f.fields.length ? `fills blank ${f.fields.join(", ")}` : "fills nothing"}{f.kept.length ? `; keeps your ${f.kept.join(", ")}` : ""}.</p>))}
      </section>

      {view.fuzzy.length ? (
        <section className="card section" aria-labelledby="fz-h">
          <h2 id="fz-h">Matches and clean-ups to confirm</h2>
          <p className="hint">These were found by name, so check them. Un-tick anything that is wrong and it will be left alone (a matched row becomes a new one instead).</p>
          <ul className="checklist" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {view.fuzzy.map((f) => (
              <li key={f.id} className="check-row"><label className="check-main"><input type="checkbox" checked={!off.has(f.id)} onChange={() => toggle(f.id)} /><span>{f.text}</span></label></li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card section" aria-labelledby="note-h">
        <h2 id="note-h">Before you apply</h2>
        <ul>{view.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        {view.previous.length ? <p className="hint">Applied before: {view.previous.map((p) => new Date(p.at).toLocaleString()).join("; ")}.</p> : null}
        <ErrorLine error={error} />
        <div className="row">
          <button type="button" className="btn btn-primary" disabled={pending || (nothing && !!view.previous.length)} onClick={() => run(async () => { const r = await applyDustUpdate(view.projectId, [...off]); if (r.ok && r.data) setReport(r.data); return r.ok ? { ok: true as const } : r; })}>
            {pending ? "Applying…" : nothing && view.previous.length ? "Already up to date" : "Apply update"}
          </button>
          <Link className="btn" href={`${base}/review`}>Cancel</Link>
        </div>
        <p className="hint">{view.entities.reduce((n, e) => n + changes(e.tally), 0)} records to add or fill. Only a person at this screen can apply it; there is no way to start equipment from here.</p>
      </section>
    </div>
  );
}
