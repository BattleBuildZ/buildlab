"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { PartIn, Settings } from "@/lib/optimizer/types";
import { stockFromRow, type StockRow } from "@/lib/optimizer/units";
import type { StockFull } from "@/lib/server/optimizer-data";
import "./optimizer.css";
import CutPanel from "./CutPanel";
import PlanPanel from "./PlanPanel";
import PlanView from "./PlanView";
import PurchasePanel from "./PurchasePanel";
import RunsPanel from "./RunsPanel";
import StockPanel from "./StockPanel";
import type { HardwareView, PurchaseView, RunView } from "./types";

type Tab = "plan" | "stock" | "runs" | "buy" | "cut";

// backHref / cutListHref let the 2.0 Design tab reuse the optimizer with its own addresses; the defaults are classic BuildLab.
export default function OptimizerClient(props: { backHref?: string; cutListHref?: string; project: { id: string; name: string }; parts: PartIn[]; stock: StockFull[]; settings: Settings; runs: RunView[]; purchases: PurchaseView[]; hardware: HardwareView[] }) {
  const { project, parts, stock, settings, runs, purchases, hardware } = props;
  const backHref = props.backHref ?? `/projects/${project.id}`;
  const cutListHref = props.cutListHref ?? `/projects/${project.id}#cut-list`;
  const [tab, setTab] = useState<Tab>(stock.length === 0 ? "stock" : "plan");
  const [viewing, setViewing] = useState<RunView | null>(null);
  const stockIn = useMemo(() => stock.map((r) => stockFromRow(r as unknown as StockRow)), [stock]);
  const materials = useMemo(() => [...new Set([...parts.map((p) => p.material), ...stock.map((s) => s.material)].filter(Boolean))].sort(), [parts, stock]);
  const approved = runs.find((r) => r.status === "approved") ?? null;
  const tabs: { id: Tab; label: string }[] = [
    { id: "plan", label: "Plan" }, { id: "stock", label: `Stock (${stock.length})` }, { id: "runs", label: `Saved plans (${runs.length})` },
    { id: "buy", label: "Purchasing" }, { id: "cut", label: "Cutting" },
  ];
  return (
    <div className="stack">
      <div className="no-print">
        <p className="crumbs"><Link href={backHref}>← {project.name}</Link></p>
        <header className="page-head"><div><h1>Cut list optimizer</h1><p className="hint">Plans which stock to buy and where to cut every part, with saw kerf, prices and what you already own. Sizes are shown in mm and in.</p></div></header>
        <div className="ob-tabs" role="tablist" aria-label="Optimizer sections">
          {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>
      </div>
      {tab === "plan" && <PlanPanel projectId={project.id} cutListHref={cutListHref} parts={parts} stock={stockIn} settings={settings} hasApproved={Boolean(approved)} onSaved={() => setTab("runs")} />}
      {tab === "stock" && <StockPanel projectId={project.id} stock={stock} materials={materials} />}
      {tab === "runs" && (
        <>
          <RunsPanel projectId={project.id} runs={runs} onView={setViewing} />
          {viewing && (
            <section className="ob-card" aria-labelledby="ob-view">
              <div className="row between"><h2 id="ob-view">{viewing.name}</h2><button type="button" className="btn btn-sm" onClick={() => setViewing(null)}>Close</button></div>
              <PlanView plan={viewing.plan} />
            </section>
          )}
        </>
      )}
      {tab === "buy" && <PurchasePanel projectId={project.id} run={approved} purchases={purchases} hardware={hardware} />}
      {tab === "cut" && <CutPanel key={approved?.id ?? "none"} projectId={project.id} run={approved} />}
    </div>
  );
}
