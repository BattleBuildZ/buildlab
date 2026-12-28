"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { aiProjectPlan } from "@/lib/actions/ai";
import type { PlanData } from "@/lib/ai/ui-types";
import { STAGE_LABEL, stageOf } from "@/lib/projects";
import { Icon } from "../icons";
import MemorySection from "./MemorySection";

const STATE_LABEL = { done: "Done", skipped: "Skipped", blocked: "Blocked", open: "Not done" } as const;

// The Project Plan beside the chat: where the project stands, what is next, and every step by group.
// It is read-only and refreshes after the conversation changes something. Editing stays in Build.
export default function PlanView({ projectId, tick }: { projectId: string; tick: number }) {
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    aiProjectPlan(projectId).then((r) => { if (!alive) return; if (r.ok && r.data) { setPlan(r.data); setErr(null); } else if (!r.ok) setErr(r.error); }).catch(() => { if (alive) setErr("Could not reach the server."); });
    return () => { alive = false; };
  }, [projectId, tick]);

  if (err && !plan) return <div className="aw-empty" role="status"><h2>Project Plan</h2><p>{err}</p></div>;
  if (!plan) return <div className="aw-empty" role="status"><p>Loading the plan…</p></div>;
  const base = `/projects/${projectId}`;
  const stage = stageOf(plan.status);
  const pct = plan.total > 0 ? Math.round((plan.done / plan.total) * 100) : 0;
  return (
    <div className="pl" data-testid="plan-view">
      <header className="pl-head">
        <h2>{plan.name}</h2>
        {stage && <span className="pl-status">{STAGE_LABEL[stage]}</span>}
      </header>
      {plan.description && <p className="pl-desc">{plan.description}</p>}
      {plan.total > 0 && (
        <div className="pl-progress">
          <div className="pl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={plan.total} aria-valuenow={plan.done} aria-label="Steps finished"><span style={{ width: `${pct}%` }} /></div>
          <span className="hint">{plan.done} of {plan.total} steps finished{plan.issues > 0 ? ` · ${plan.issues} open ${plan.issues === 1 ? "issue" : "issues"}` : ""}</span>
        </div>
      )}
      {plan.next && (
        <p className="pl-next"><strong>Next step:</strong> <Link href={`${base}/build?step=${plan.next.id}`}>{plan.next.title}</Link></p>
      )}
      {plan.total === 0 ? (
        <div className="pl-empty">
          <p><strong>No steps yet.</strong></p>
          <p className="hint">Tell the Assistant what you are building and ask it for the steps. It shows them to you first, and nothing is added until you accept.</p>
        </div>
      ) : plan.groups.map((g) => (
        <section key={g.id} className="pm-group">
          {g.name && <h3 className="pm-group-h">{g.name} <span className="pm-count">{g.steps.filter((s) => s.state === "done" || s.state === "skipped").length}/{g.steps.length}</span></h3>}
          <ul className="pm-steps">
            {g.steps.map((s) => (
              <li key={s.id}>
                <Link className={`pm-step${s.state === "done" || s.state === "skipped" ? " is-done" : ""}`} href={`${base}/build?step=${s.id}`}>
                  <span className={`pm-tick${s.state === "done" ? " on" : ""}`} role="img" aria-label={STATE_LABEL[s.state]}>{s.state === "done" && <Icon name="check" size={12} />}</span>
                  <span>{s.title}{s.optional && <span className="pm-opt"> optional</span>}{s.state === "blocked" && <span className="pm-opt"> blocked</span>}{s.state === "skipped" && <span className="pm-opt"> skipped</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <MemorySection projectId={projectId} tick={tick} />
      <p className="pl-links">
        <Link className="btn btn-sm" href={`${base}/build`}>Open all steps</Link>{" "}
        {plan.status === "in_progress" && <Link className="btn btn-sm" href={`${base}/workshop`}>Workshop Mode</Link>}
      </p>
    </div>
  );
}
