"use client";

import { useEffect, useState } from "react";
import { addMemory, listMemory, removeMemory, updateMemory } from "@/lib/actions/memory";
import { both } from "@/lib/ai/context";
import { MEMORY_KINDS, MEMORY_LABEL, MEMORY_PLURAL, MM_PER_IN, type MemoryKind } from "@/lib/ai/memory";
import type { MemoryRow } from "@/lib/ai/ui-types";
import { ErrorLine, useRun } from "@/components/project/ui";

type Draft = { id: string | null; kind: MemoryKind; title: string; detail: string; size: string; unit: "mm" | "in" };
const blank = (kind: MemoryKind = "decision"): Draft => ({ id: null, kind, title: "", detail: "", size: "", unit: "mm" });
const fromRow = (m: MemoryRow): Draft => ({ id: m.id, kind: m.kind, title: m.title, detail: m.detail ?? "", size: m.mm === null ? "" : String(m.mm), unit: "mm" });

// What this project has settled: decisions, named measurements (always in mm and in), and requirements or notes.
// You add and edit items here; the Assistant can also propose items in the chat, and you accept them. "Remove" puts an item away.
export default function MemorySection({ projectId, tick }: { projectId: string; tick: number }) {
  const [items, setItems] = useState<MemoryRow[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const r = useRun();

  const reload = () => listMemory(projectId).then((x) => { if (x.ok) { setItems(x.data ?? []); setLoadErr(null); } else setLoadErr(x.error); }).catch(() => setLoadErr("Could not reach the server."));
  useEffect(() => {
    let alive = true;
    listMemory(projectId).then((x) => { if (!alive) return; if (x.ok) { setItems(x.data ?? []); setLoadErr(null); } else setLoadErr(x.error); }).catch(() => { if (alive) setLoadErr("Could not reach the server."); });
    return () => { alive = false; };
  }, [projectId, tick]);

  function save() {
    if (!draft) return;
    const n = draft.size.trim() === "" ? NaN : Number(draft.size);
    const body: Record<string, unknown> = { kind: draft.kind, title: draft.title, ...(draft.detail.trim() ? { detail: draft.detail } : {}) };
    if (draft.kind === "measurement") { if (!Number.isFinite(n)) { r.run(async () => ({ ok: false as const, error: "Enter the size as a number." })); return; } body[draft.unit === "mm" ? "mm" : "inch"] = n; }
    r.run(() => (draft.id ? updateMemory(draft.id, body) : addMemory(projectId, body)), () => { setDraft(null); void reload(); });
  }

  const form = draft && (
    <form className="mem-form" onSubmit={(e) => { e.preventDefault(); save(); }} aria-label={draft.id ? "Edit item" : "Add item"}>
      {!draft.id && (
        <label>Kind
          <select className="input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as MemoryKind })}>
            {MEMORY_KINDS.map((k) => <option key={k} value={k}>{MEMORY_LABEL[k]}</option>)}
          </select>
        </label>
      )}
      <label>{draft.kind === "measurement" ? "Name of the size" : "Short title"}
        <input className="input" maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder={draft.kind === "measurement" ? "Seat height" : draft.kind === "decision" ? "Use 18 mm birch ply" : "Must be safe for a toddler"} required />
      </label>
      {draft.kind === "measurement" && (
        <div className="mem-size">
          <label>Size
            <input className="input" inputMode="decimal" value={draft.size} onChange={(e) => setDraft({ ...draft, size: e.target.value })} placeholder="300" required />
          </label>
          <label>Unit
            <select className="input" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value as "mm" | "in" })}>
              <option value="mm">mm</option><option value="in">in</option>
            </select>
          </label>
          {draft.size.trim() !== "" && Number.isFinite(Number(draft.size)) && Number(draft.size) > 0 && (
            <span className="hint mem-conv">{draft.unit === "mm" ? both(Number(draft.size), null) : both(Number(draft.size) * MM_PER_IN, null)}</span>
          )}
        </div>
      )}
      <label>Details (optional)
        <textarea className="input" rows={2} maxLength={2000} value={draft.detail} onChange={(e) => setDraft({ ...draft, detail: e.target.value })} />
      </label>
      <div className="ai-row">
        <button type="submit" className="btn btn-sm btn-primary" disabled={r.pending}>{draft.id ? "Save changes" : "Add to memory"}</button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={r.pending} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>
  );

  return (
    <section className="mem" data-testid="project-memory" aria-label="Project memory">
      <h3 className="pm-group-h">Project memory <span className="pm-count">{items?.length ?? 0}</span></h3>
      <p className="hint">What this project has settled. The Assistant reads it on every answer. It can propose items in the chat, and nothing is saved until you accept.</p>
      {loadErr && <div className="ai-problem" role="status">{loadErr}</div>}
      {!loadErr && items === null && <p className="hint">Loading…</p>}
      {items && items.length === 0 && !draft && <p className="hint">Nothing saved yet.</p>}
      {items && MEMORY_KINDS.map((k) => {
        const list = items.filter((m) => m.kind === k);
        if (list.length === 0) return null;
        return (
          <div key={k} className="mem-group">
            <h4>{MEMORY_PLURAL[k]}</h4>
            <ul className="mem-list">
              {list.map((m) => (
                <li key={m.id} className="mem-item">
                  {draft?.id === m.id ? form : (
                    <>
                      <div>
                        <strong>{m.title}</strong>{m.kind === "measurement" && m.mm !== null && <> <span className="mem-val">{both(m.mm, null)}</span></>}
                        {m.source === "assistant" && <span className="pm-opt"> from the Assistant</span>}
                        {m.detail && <p className="hint">{m.detail}</p>}
                      </div>
                      <span className="mem-acts">
                        <button type="button" className="btn btn-ghost btn-sm" disabled={r.pending} onClick={() => setDraft(fromRow(m))}>Edit</button>
                        <button type="button" className="btn btn-ghost btn-sm" title="Puts it away. The Assistant stops using it." disabled={r.pending} onClick={() => r.run(() => removeMemory(m.id), () => { void reload(); })}>Remove</button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {draft && !draft.id && form}
      {!draft && !loadErr && <p><button type="button" className="btn btn-sm" onClick={() => setDraft(blank())}>Add an item</button></p>}
      <ErrorLine error={r.error} />
    </section>
  );
}
