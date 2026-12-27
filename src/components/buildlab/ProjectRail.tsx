"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Icon } from "./icons";

export type RailStep = { id: string; title: string; done: boolean; optional: boolean };
export type RailGroup = { id: string; name: string; steps: RailStep[] };
export type RailData = {
  projectId: string;
  status: string;
  show: { design: boolean; components: boolean; wiring: boolean; code: boolean; testing: boolean };
  groups: RailGroup[];
  designs: { id: string; name: string }[];
  code: { id: string; title: string }[];
};

// Project Mode: the project's contents on the left, whatever you pick on the right. Sections fold up; Build Steps starts open.
export default function ProjectRail(props: { data: RailData }) {
  return <Suspense fallback={<aside className="pm-rail" aria-label="Project contents" />}><Rail {...props} /></Suspense>;
}

function Rail({ data }: { data: RailData }) {
  const path = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);       // phones: contents folded away until asked for
  const [narrow, setNarrow] = useState(false);   // desktop: slide the contents away to give the page the full width
  const [hideDone, setHideDone] = useState(false);
  const base = `/projects/${data.projectId}`;
  const here = (href: string, exact = false) => (exact ? path === href : path === href || path.startsWith(href + "/"));
  const step = sp.get("step");
  const total = data.groups.reduce((n, g) => n + g.steps.length, 0);
  const done = data.groups.reduce((n, g) => n + g.steps.filter((s) => s.done).length, 0);
  const link = (href: string, label: string, opts: { exact?: boolean; icon?: Parameters<typeof Icon>[0]["name"] } = {}) => (
    <Link key={href} className="pm-item" href={href} aria-current={here(href, opts.exact) ? "page" : undefined}>{opts.icon && <Icon name={opts.icon} size={16} />}<span>{label}</span></Link>
  );
  const sec = (id: string, title: string, count: string | null, body: React.ReactNode, openByDefault = false) => (
    <details className="pm-sec" open={openByDefault || undefined} data-testid={`pm-${id}`}>
      <summary><span>{title}</span>{count && <span className="pm-count">{count}</span>}<Icon name="chevron" size={14} /></summary>
      <div className="pm-body">{body}</div>
    </details>
  );
  return (
    <aside className={`pm-rail${open ? " is-open" : ""}${narrow ? " is-narrow" : ""}`} aria-label="Project contents">
      <div className="pm-head">
        <button type="button" className="btn btn-sm pm-fold" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Hide project contents" : "Project contents"}</button>
        <button type="button" className="btn btn-ghost btn-sm pm-slide" aria-label={narrow ? "Show project contents" : "Hide project contents"} aria-pressed={narrow} onClick={() => setNarrow((n) => !n)}><Icon name="chevron" size={16} /></button>
      </div>
      <div className="pm-content">
        {link(base, "Project Summary", { exact: true, icon: "tiles" })}
        {sec("steps", "Build Steps", total > 0 ? `${done}/${total}` : null, (
          <>
            <div className="pm-tools">
              <Link className="pm-item pm-item-strong" href={`${base}/build`} aria-current={path === `${base}/build` && !step ? "page" : undefined}><span>All steps and editor</span></Link>
              {data.status === "in_progress" && <Link className="pm-item pm-item-strong" href={`${base}/workshop`}><Icon name="play" size={16} /><span>Workshop Mode</span></Link>}
              {total > 0 && <button type="button" className="btn btn-ghost btn-sm" aria-pressed={hideDone} onClick={() => setHideDone((h) => !h)}>{hideDone ? "Show completed" : "Hide completed"}</button>}
            </div>
            {total === 0 && <p className="hint pm-empty">No steps yet.</p>}
            {data.groups.map((g) => {
              const steps = hideDone ? g.steps.filter((s) => !s.done) : g.steps;
              if (steps.length === 0) return null;
              return (
                <div key={g.id} className="pm-group">
                  {g.name && <h3 className="pm-group-h">{g.name} <span className="pm-count">{g.steps.filter((s) => s.done).length}/{g.steps.length}</span></h3>}
                  <ul className="pm-steps">
                    {steps.map((s) => (
                      <li key={s.id}>
                        <Link className={`pm-step${s.done ? " is-done" : ""}`} href={`${base}/build?step=${s.id}`} aria-current={path === `${base}/build` && step === s.id ? "page" : undefined}>
                          <span className={`pm-tick${s.done ? " on" : ""}`} role="img" aria-label={s.done ? "Done" : "Not done"}>{s.done && <Icon name="check" size={12} />}</span>
                          <span>{s.title}{s.optional && <span className="pm-opt"> optional</span>}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </>
        ), true)}
        {data.show.design && sec("designs", "Designs", String(data.designs.length), (
          <>
            {data.designs.map((d) => link(`${base}/design/editor/${d.id}`, d.name || "Untitled design", { icon: "ruler" }))}
            {link(`${base}/design`, "Design, cut list and printing", { icon: "ruler" })}
          </>
        ))}
        {data.show.components && sec("components", "Components", null, <>{link(`${base}/components`, "Components and inventory", { icon: "parts" })}</>)}
        {data.show.code && sec("code", "Code", String(data.code.length), (
          <>
            {data.code.map((c) => link(`${base}/code/${c.id}`, c.title, { icon: "code" }))}
            {link(`${base}/code`, "All code files", { exact: true, icon: "code" })}
          </>
        ))}
        {data.show.wiring && sec("wiring", "Wiring", null, <>{link(`${base}/wiring`, "Boards, pins and connections", { icon: "chip" })}</>)}
        {sec("files", "Images and Files", null, <>{link(`${base}/files`, "Files, photos and models", { icon: "folder" })}</>)}
        {data.show.testing && sec("testing", "Testing", null, (
          <>
            {link(`${base}/build/testing`, "Tests and results", { icon: "check" })}
            {link(`${base}/build/troubleshooting`, "Troubleshooting", { icon: "list" })}
          </>
        ))}
      </div>
    </aside>
  );
}
