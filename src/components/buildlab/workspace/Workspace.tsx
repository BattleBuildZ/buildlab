"use client";

import { useRef, useState } from "react";
import { Icon } from "../icons";

export type WorkspaceView = { id: string; label: string; icon?: React.ReactNode; node: React.ReactNode };
type Focus = "both" | "left" | "right";
const KEY = "buildlab.ai.split";
const MIN = 0.2, MAX = 0.8;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));

function loadSplit(): number {
  try { const v = Number(window.localStorage.getItem(KEY)); return Number.isFinite(v) && v >= MIN && v <= MAX ? v : 0.4; } catch { return 0.4; }
}

// The split screen: the conversation on the left, the working area on the right, a draggable divider between them.
// Either side can fill the whole area, and both scroll on their own. On a phone it becomes two tabs.
export default function Workspace({ left, leftActions, leftOverlay, views, nudge, onClose, modeSelect, initialView }: { modeSelect?: boolean; initialView?: string | null; nudge?: { id: string; key: string } | null; left: React.ReactNode; leftActions?: React.ReactNode; leftOverlay?: React.ReactNode; views: WorkspaceView[]; onClose: () => void }) {
  const [frac, setFrac] = useState(loadSplit);
  const [focus, setFocus] = useState<Focus>("both");
  const [tab, setTab] = useState<"chat" | "work">("chat");
  const [viewId, setViewId] = useState<string | null>(initialView ?? null);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // A new draft from the assistant brings its own view to the front, once. After that the person is free to pick another.
  const [seenNudge, setSeenNudge] = useState<string | null>(null);
  if (nudge && nudge.key !== seenNudge) { setSeenNudge(nudge.key); if (views.some((v) => v.id === nudge.id)) setViewId(nudge.id); }
  const view = views.find((v) => v.id === viewId) ?? views[0] ?? null;

  const save = (f: number) => { try { window.localStorage.setItem(KEY, String(f)); } catch { /* private mode: the split just is not remembered */ } };
  function move(e: React.PointerEvent) {
    if (!dragging || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setFrac(clamp((e.clientX - r.left) / r.width));
  }
  function drop(e: React.PointerEvent) {
    if (!dragging) return;
    setDragging(false);
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already released */ }
    save(frac);
  }
  function key(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = clamp(frac - step);
    else if (e.key === "ArrowRight") next = clamp(frac + step);
    else if (e.key === "Home") next = 0.5;
    if (next === null) return;
    e.preventDefault(); setFrac(next); save(next);
  }

  // Hidden panes leave the grid, so an expanded side is simply the only column.
  const cols = focus === "both" ? `minmax(0,${frac}fr) 12px minmax(0,${1 - frac}fr)` : "minmax(0,1fr)";
  return (
    <div className={`aw aw-tab-${tab}${dragging ? " aw-dragging" : ""}`} data-focus={focus} data-testid="ai-workspace">
      <div className="aw-phone-tabs" role="tablist" aria-label="Workspace sections">
        <button type="button" role="tab" id="aw-t-chat" aria-selected={tab === "chat"} aria-controls="aw-left" onClick={() => setTab("chat")}>Chat</button>
        <button type="button" role="tab" id="aw-t-work" aria-selected={tab === "work"} aria-controls="aw-right" onClick={() => setTab("work")}>Workspace</button>
        <button type="button" className="aw-close" onClick={onClose}>Close assistant</button>
      </div>
      <div ref={box} className="aw-grid" style={{ gridTemplateColumns: cols }}>
        <section id="aw-left" className="aw-pane aw-left" aria-label="Assistant chat" hidden={focus === "right"}>
          <div className="aw-pane-bar">
            <strong className="aw-title"><Icon name="sparkle" size={22} /> BuildLab Assistant</strong>
            <span className="aw-bar-btns">
              {leftActions}
              <button type="button" className="aw-ico" aria-label={focus === "left" ? "Restore split" : "Expand chat"} title={focus === "left" ? "Restore split" : "Expand chat"} aria-pressed={focus === "left"} onClick={() => setFocus(focus === "left" ? "both" : "left")}><Icon name="expand" size={20} /></button>
              <button type="button" className="aw-ico aw-close-desktop" aria-label="Close assistant" title="Close assistant" onClick={onClose}><Icon name="close" size={20} /></button>
            </span>
          </div>
          {leftOverlay}
          <div className="aw-body">{left}</div>
        </section>
        <div
          className="aw-divider" role="separator" aria-orientation="vertical" aria-label="Resize chat and workspace" aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(frac * 100)} tabIndex={0}
          onPointerDown={(e) => { if (focus !== "both") return; e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setDragging(true); }}
          onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} onKeyDown={key} onDoubleClick={() => { setFrac(0.5); save(0.5); }}
          hidden={focus !== "both"}
        ><span aria-hidden="true" className="aw-grip" /></div>
        <section id="aw-right" className="aw-pane aw-right" aria-label="Workspace" hidden={focus === "left"}>
          <div className="aw-pane-bar">
            {views.length > 0 && modeSelect ? (
              <label className="aw-mode"><span className="aw-sr">Workspace mode</span>
                <select className="input" aria-label="Workspace mode" value={view?.id ?? ""} onChange={(e) => setViewId(e.target.value)}>
                  {views.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
              </label>
            ) : views.length > 0 ? (
              <div className="aw-views" role="tablist" aria-label="Views">
                {views.map((v) => <button key={v.id} type="button" role="tab" aria-selected={view?.id === v.id} onClick={() => setViewId(v.id)}>{v.icon}{v.label}</button>)}
              </div>
            ) : <strong>Workspace</strong>}
            <span className="aw-bar-btns"><button type="button" className="aw-ico" aria-label={focus === "right" ? "Restore split" : "Expand workspace"} title={focus === "right" ? "Restore split" : "Expand workspace"} aria-pressed={focus === "right"} onClick={() => setFocus(focus === "right" ? "both" : "right")}><Icon name="expand" size={20} /></button></span>
          </div>
          <div className="aw-scroll">
            {view ? view.node : (
              <div className="aw-empty" data-testid="aw-empty">
                <h2>Nothing to show here yet</h2>
                <p>Screen previews, code and diagrams from the assistant will appear on this side. Ask it a question on the left to get started.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
