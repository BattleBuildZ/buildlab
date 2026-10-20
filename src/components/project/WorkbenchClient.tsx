"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { setHardwareReady, setStepDone } from "@/app/(app)/projects/[id]/actions";
import { cutCount, hardwareCount, overall, stepCount, type Count } from "@/lib/progress";
import type { CutItem, Hardware, Phase, Step } from "@/lib/project-types";
import { FABRICATION_BADGE, FABRICATION_LABEL, STATUS_LABEL, type FabricationType } from "@/lib/fabrication";
import {
  ChecklistStrip,
  ComponentTile,
  ConnectionStatus,
  ContextInspector,
  MeasurementList,
  MeasurementRow,
  ReferenceViewer,
  VisualWorkbench,
  WorkspaceHeader,
  type CheckTile,
  type RefImage,
  type SaveState,
} from "@/components/workspace";
import { ErrorLine, useRun } from "./ui";

type PrintBrief = { id: string; name: string; completed_at: string | null };

const num = (v: number | string | null) => (v === null || v === undefined || v === "" ? null : Number(v));
const fmtQty = (n: number | null) => (n === null ? "—" : String(parseFloat(n.toFixed(3))));

export default function WorkbenchClient({
  project,
  types,
  hardware,
  phases,
  steps,
  cutItems,
  printParts,
  hasPrinting,
  images,
}: {
  project: { id: string; name: string; type: string; status: string };
  types: FabricationType[];
  hardware: Hardware[];
  phases: Phase[];
  steps: Step[];
  cutItems: CutItem[];
  printParts: PrintBrief[];
  hasPrinting: boolean;
  images: RefImage[];
}) {
  const [sel, setSel] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const { pending, error, setError, run } = useRun();

  const cut = cutCount(cutItems);
  const hw = hardwareCount(hardware);
  const st = stepCount(steps);
  const print: Count = hasPrinting ? { done: printParts.filter((p) => p.completed_at).length, total: printParts.length } : { done: 0, total: 0 };
  // Same counting rules as the project Summary: every cut unit, hardware line, print part and build step is one item.
  const all = overall(cut, hw, st, print);

  const phaseName = useMemo(() => new Map(phases.map((p) => [p.id, p.name])), [phases]);

  const tiles: CheckTile[] = [
    ...hardware.map((h) => ({ id: `hw:${h.id}`, label: h.name, group: "Hardware", done: h.is_ready })),
    ...steps.map((s) => ({ id: `step:${s.id}`, label: s.title, group: "Build steps", done: Boolean(s.completed_at) })),
    ...(cut.total > 0 ? [{ id: "cut", label: "Cut list", group: "Elsewhere in this project", done: cut.done === cut.total, sub: `${cut.done}/${cut.total} pieces`, href: `/projects/${project.id}#cut-list` }] : []),
    ...(hasPrinting && print.total > 0 ? [{ id: "print", label: "Print checklist", group: "Elsewhere in this project", done: print.done === print.total, sub: `${print.done}/${print.total} parts`, href: `/projects/${project.id}#print` }] : []),
  ];

  function select(id: string) {
    setSel(id);
    setError(null);
    // On narrow screens the inspector sits below the surface, so bring it into view.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1099px)").matches) {
      const el = document.getElementById("ws-inspector");
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
      el?.focus({ preventScroll: true });
    }
  }

  function changed(fn: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setSave("saving");
    run(fn, () => setSave("saved"));
  }
  const shownSave: SaveState = pending ? "saving" : error ? "error" : save;

  const selHw = sel?.startsWith("hw:") ? hardware.find((h) => `hw:${h.id}` === sel) : undefined;
  const selStep = sel?.startsWith("step:") ? steps.find((s) => `step:${s.id}` === sel) : undefined;

  const typeTags = types.map((t) => <span key={t} className={`ws-tag`} data-fab={FABRICATION_BADGE[t]}>{FABRICATION_LABEL[t]}</span>);

  return (
    <div className="ws">
      <WorkspaceHeader
        crumbs={<><Link href="/projects">Projects</Link> / <Link href={`/projects/${project.id}`}>{project.name}</Link> / Workbench</>}
        title={project.name}
        tags={<>
          <span className="ws-tag">{project.type === "sourced" ? "Sourced" : "Custom"}</span>
          <span className="ws-tag">{STATUS_LABEL[project.status] ?? project.status}</span>
          {typeTags}
        </>}
        connection={<ConnectionStatus state="offline" />}
        save={shownSave}
        actions={<Link className="ws-btn" href={`/projects/${project.id}`}>Open full project</Link>}
        overflow={<>
          <Link href={`/projects/${project.id}#hardware`}>Hardware list</Link>
          <Link href={`/projects/${project.id}#cut-list`}>Cut list</Link>
          <Link href={`/projects/${project.id}#steps`}>Build steps</Link>
        </>}
      />

      <div className="ws-main">
        <VisualWorkbench
          label="Work surface"
          eyebrow="01 / Work surface"
          caption={images.length ? `${images.length} reference image${images.length === 1 ? "" : "s"}` : "No reference image"}
          footer={<><span>Reference photos and drawings only. This is not a verified wiring or pin map.</span><span className="ws-label">Select a part below to inspect</span></>}
        >
          <ReferenceViewer
            images={images}
            emptyText={<><p className="ws-label">Nothing to show yet</p><p>Add a photo or drawing in this project&rsquo;s Files panel and it appears here.</p><p><Link href={`/projects/${project.id}#summary`}>Open Files</Link></p></>}
          />
          <ul className="ws-tiles" aria-label="Hardware and parts">
            {hardware.length === 0 ? (
              <li style={{ gridColumn: "1 / -1", padding: "14px", listStyle: "none" }} className="ws-count-empty">No hardware listed yet. Add it under Hardware &amp; Fasteners on the project page.</li>
            ) : (
              hardware.map((h) => {
                const req = num(h.quantity_required);
                const got = num(h.quantity_acquired);
                return (
                  <ComponentTile
                    key={h.id}
                    title={h.name}
                    sub={`${fmtQty(got)} / ${fmtQty(req)} pcs`}
                    status={h.is_ready ? "done" : "todo"}
                    statusLabel={h.is_ready ? "Ready" : "Not ready"}
                    done={h.is_ready}
                    selected={sel === `hw:${h.id}`}
                    onSelect={() => select(`hw:${h.id}`)}
                  />
                );
              })
            )}
          </ul>
        </VisualWorkbench>

        <ContextInspector
          eyebrow="02 / Inspector"
          title={selHw?.name ?? selStep?.title}
          kicker={selHw ? "Hardware" : selStep ? `Build step${selStep.phase_id && phaseName.get(selStep.phase_id) ? ` · ${phaseName.get(selStep.phase_id)}` : ""}` : undefined}
          footer={selHw || selStep ? <span>{(selHw?.is_ready ?? Boolean(selStep?.completed_at)) ? "Marked done by you" : "Not marked done yet"}</span> : undefined}
        >
          {selHw ? (
            <>
              <MeasurementList label="Quantities">
                <MeasurementRow label="Required" value={fmtQty(num(selHw.quantity_required))} unit="pcs" />
                <MeasurementRow label="Acquired" value={fmtQty(num(selHw.quantity_acquired))} unit="pcs" />
                {num(selHw.quantity_required) !== null && num(selHw.quantity_acquired) !== null && (
                  <MeasurementRow
                    label="Still needed"
                    value={fmtQty(Math.max(0, (num(selHw.quantity_required) ?? 0) - (num(selHw.quantity_acquired) ?? 0)))}
                    unit="pcs"
                    state={(num(selHw.quantity_acquired) ?? 0) >= (num(selHw.quantity_required) ?? 0) ? "done" : "todo"}
                    stateLabel={(num(selHw.quantity_acquired) ?? 0) >= (num(selHw.quantity_required) ?? 0) ? "Enough acquired" : "Short"}
                  />
                )}
              </MeasurementList>
              {selHw.notes ? <p className="ws-prewrap">{selHw.notes}</p> : null}
              {selHw.product_url ? <p><a href={selHw.product_url} target="_blank" rel="noopener noreferrer">Product link ↗</a></p> : null}
              <button type="button" className={selHw.is_ready ? "ws-btn" : "ws-btn ws-btn-primary"} disabled={pending} onClick={() => changed(() => setHardwareReady(project.id, selHw.id, !selHw.is_ready))}>
                {selHw.is_ready ? "Mark not ready" : "Mark ready"}
              </button>
              <ErrorLine error={error} />
              <p className="ws-label"><Link href={`/projects/${project.id}#hardware`}>Edit in the hardware list</Link></p>
            </>
          ) : selStep ? (
            <>
              {selStep.instructions ? <p className="ws-prewrap">{selStep.instructions}</p> : <p className="ws-empty">No instructions written for this step.</p>}
              <button type="button" className={selStep.completed_at ? "ws-btn" : "ws-btn ws-btn-primary"} disabled={pending} onClick={() => changed(() => setStepDone(project.id, selStep.id, !selStep.completed_at))}>
                {selStep.completed_at ? "Mark not done" : "Mark done"}
              </button>
              <ErrorLine error={error} />
              <p className="ws-label"><Link href={`/projects/${project.id}#steps`}>Edit in build steps</Link></p>
            </>
          ) : (
            <>
              <p>Select a part under the work surface, or an item in the checklist, to see its details here.</p>
              <p className="ws-label">Nothing is selected</p>
            </>
          )}
        </ContextInspector>
      </div>

      <ChecklistStrip tiles={tiles} selectedId={sel} onSelect={select} done={all.done} total={all.total} countLabel="Project items done" />
    </div>
  );
}
