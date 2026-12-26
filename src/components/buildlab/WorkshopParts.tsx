"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { getFileUrl } from "@/lib/actions/project-files";
import { ErrorLine, useRun } from "@/components/project/ui";
import type { BuildData, BuildGroup, BuildStep, StepResource, StepResult } from "@/lib/build/types";

// Pieces of the split-screen Workshop. Looks and links only: nothing here saves anything.

// True on a phone-sized screen. Starts false so the server and the first browser paint agree.
export function useNarrow(px = 820): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const q = window.matchMedia(`(max-width: ${px}px)`);
    const h = () => setNarrow(q.matches);
    h(); q.addEventListener("change", h);
    return () => q.removeEventListener("change", h);
  }, [px]);
  return narrow;
}

export const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" });

// A picture, shown large. Project files get a short-lived private link (the same one Download uses); web pictures load as they are.
export function StepImage({ projectId, r, locator }: { projectId: string; r: StepResource; locator?: string }) {
  const [src, setSrc] = useState<string | null>(r.url ?? null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (r.url || r.refTable !== "project_assets" || !r.refId) return;
    let live = true;
    void getFileUrl(projectId, r.refId, "display").then((x) => { if (!live) return; if (x.ok && x.data) setSrc(x.data.url); else setFailed(true); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [projectId, r.url, r.refTable, r.refId]);
  return (
    <figure className="wsx-pic" id={`res-${r.id}`}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <button type="button" className="wsx-pic-btn" onClick={() => setBig(true)} aria-label={`Enlarge picture: ${r.title}`}><img src={src} alt={r.title} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /></button>
      ) : <div className="wsx-pic-missing">{failed ? "This picture could not be loaded." : "Loading picture…"}</div>}
      <figcaption><strong>{r.title}</strong>{locator ? <span className="hint"> · {locator}</span> : null}</figcaption>
      {src && !failed && (
        <Modal open={big} onClose={() => setBig(false)} title={r.title}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={r.title} style={{ maxWidth: "100%", height: "auto", display: "block" }} />
        </Modal>
      )}
    </figure>
  );
}

// "Open at page 4" for a PDF, in a new tab. The tab opens first so the browser does not block it.
export function OpenAt({ projectId, r, page, label }: { projectId: string; r: StepResource; page?: number; label: string }) {
  const run = useRun();
  const frag = page ? `#page=${page}` : "";
  if (r.url) return <a className="btn btn-sm" href={r.url + frag} target="_blank" rel="noreferrer noopener">{label}</a>;
  if (r.refTable !== "project_assets" || !r.refId) return null;
  const refId = r.refId;
  return (
    <>
      <button type="button" className="btn btn-sm" disabled={run.pending} onClick={() => {
        const w = window.open("about:blank", "_blank");
        run.run(async () => {
          const res = await getFileUrl(projectId, refId, "display");
          if (res.ok && res.data) { if (w) { w.opener = null; w.location.href = res.data.url + frag; } else window.location.assign(res.data.url + frag); }
          else w?.close();
          return res;
        });
      }}>{run.pending ? "Opening…" : label}</button>
      <ErrorLine error={run.error} />
    </>
  );
}

// Where a kind of part lives in the project, so a part can link to its own page.
export function partHref(projectId: string, kind: string): { href: string; label: string } | null {
  if (kind === "component" || kind === "board" || kind === "part") return { href: `/projects/${projectId}/components`, label: "Open in Components" };
  if (kind === "wiring") return { href: `/projects/${projectId}/wiring`, label: "Open in Wiring" };
  return null;
}

type Row = { step: BuildStep; result: StepResult | undefined };
const isDone = (r: StepResult | undefined) => r?.status === "done" || r?.status === "skipped";

// The left list: every step by stage as a tick box. The step you are on opens to show what is passed in as children.
export function StepList({ build, steps, currentId, go, onTick, busy, issueFor, children }: {
  build: BuildData; steps: BuildStep[]; currentId: string; go: (id: string) => void;
  onTick: (s: BuildStep, on: boolean) => void; busy: { id: string; on: boolean } | null; issueFor: (id: string) => number; children: React.ReactNode;
}) {
  const groups: BuildGroup[] = [...build.groups].sort((a, b) => a.sortOrder - b.sortOrder);
  const sections: { key: string; name: string | null; rows: Row[] }[] = [];
  const known = new Set(groups.map((g) => g.id));
  for (const g of groups) sections.push({ key: g.id, name: g.name, rows: steps.filter((s) => s.groupId === g.id).map((s) => ({ step: s, result: build.results[s.id] })) });
  const loose = steps.filter((s) => !s.groupId || !known.has(s.groupId));
  if (loose.length) sections.push({ key: "loose", name: groups.length ? "Other steps" : null, rows: loose.map((s) => ({ step: s, result: build.results[s.id] })) });
  useEffect(() => { document.getElementById(`wsx-row-${currentId}`)?.scrollIntoView({ block: "nearest" }); }, [currentId]);
  return (
    <nav className="wsx-list" aria-label="Checklist">
      {sections.filter((s) => s.rows.length > 0).map((s) => {
        const done = s.rows.filter((r) => isDone(r.result)).length;
        return (
          <section key={s.key} className="wsx-stage">
            {s.name && <h2 className="wsx-stage-h">{s.name}<span className="hint"> {done} of {s.rows.length}</span></h2>}
            <ul className="wsx-rows">
              {s.rows.map(({ step, result }) => {
                const cur = step.id === currentId, working = busy?.id === step.id, d = working ? busy.on : isDone(result), n = issueFor(step.id);
                return (
                  <li key={step.id} id={`wsx-row-${step.id}`} className="wsx-row" data-current={cur} data-done={d}>
                    <div className="wsx-row-top">
                      <input type="checkbox" className="wsx-tick" checked={d} disabled={!!busy} aria-label={`${d ? "Reopen" : "Finish"} step: ${step.title}`} onChange={(e) => onTick(step, e.target.checked)} />
                      <button type="button" className="wsx-title" aria-current={cur ? "step" : undefined} onClick={() => go(step.id)}>{step.title}</button>
                      {step.optional && <span className="badge badge-type">Optional</span>}
                      {result?.status === "blocked" && <span className="bl-flag">Blocked</span>}
                      {n > 0 && <span className="bl-flag">{n} issue{n === 1 ? "" : "s"}</span>}
                    </div>
                    {cur && <div className="wsx-open">{children}</div>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}

export function CutListCard({ projectId, items }: { projectId: string; items: number }) {
  const base = `/projects/${projectId}/design`;
  return (
    <section className="stack wsx-cut" aria-label="Workbench cut list" id="wsx-cut">
      <h2>Workbench cut list</h2>
      <p className="hint">{items > 0 ? `${items} cut${items === 1 ? "" : "s"} listed for this project. All sizes are shown in mm and in.` : "No cuts listed yet for this project."}</p>
      <div className="row">
        <Link className="btn" href={base}>Open cut list</Link>
        {items > 0 && <Link className="btn" href={`${base}/optimizer`}>Optimize cuts</Link>}
        {items > 0 && <Link className="btn btn-ghost" href={`/projects/${projectId}/design/cut-sheet`}>Print cut sheet</Link>}
      </div>
    </section>
  );
}
