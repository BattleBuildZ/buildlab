"use client";

import { useEffect, useRef, useState } from "react";
import { controlMessage, extractControls, frameDocument } from "@/lib/ai/preview";
import type { ScreenPreview } from "@/lib/ai/ui-types";

const BEZEL = 14;   // px of black frame on each side, before scaling
const STATUS: Record<ScreenPreview["status"], string> = { draft: "Draft. Not saved yet.", applied: "Applied. Saved as a code file.", saved: "Saved code file." };

// A picture of what a small screen would show, with simulated buttons. The page runs in a locked frame:
// scripts only, no same-origin access (so no cookies, storage or BuildLab data), no network (security policy), no hardware.
export default function ScreenPreviewView({ p }: { p: ScreenPreview | null }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [avail, setAvail] = useState<{ w: number; h: number }>({ w: 600, h: 600 });
  const [run, setRun] = useState(0);   // restarts the page from its first state

  useEffect(() => {
    // The size to fit is the pane that scrolls, not this block (which grows with its own content).
    const el = box.current?.parentElement; if (!el) return;
    const read = () => setAvail({ w: el.clientWidth - 28, h: el.clientHeight - 28 });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, [p?.proposalId, p?.file]);

  if (!p) {
    return (
      <div className="aw-empty" data-testid="aw-empty">
        <h2>No screen preview yet</h2>
        <p>Ask the assistant to show what a screen could look like, for example &ldquo;Show me a scoreboard for this display.&rdquo; It appears here, and nothing is saved until you apply it.</p>
      </div>
    );
  }
  const controls = extractControls(p.html);
  const outerW = p.width + BEZEL * 2, outerH = p.height + BEZEL * 2;
  // Room left for the caption, the buttons and the notes under the frame.
  const scale = Math.max(0.25, Math.min(2, (avail.w - 8) / outerW, (avail.h - (controls.length ? 150 : 110)) / outerH));
  const press = (id: string) => frame.current?.contentWindow?.postMessage(controlMessage(id), "*");
  return (
    <div className="aw-sp" ref={box} data-testid="screen-preview" data-status={p.status}>
      <p className="aw-sp-cap">{p.label ? `${p.label} · ` : ""}{p.width} × {p.height}</p>
      <div className="aw-sp-dev" style={{ width: outerW * scale, height: outerH * scale }}>
        <div className="aw-sp-bezel" style={{ width: outerW, height: outerH, padding: BEZEL, transform: `scale(${scale})` }}>
          <iframe
            key={`${p.proposalId ?? p.resourceId ?? "f"}-${run}`} ref={frame} title="Screen preview" className="aw-sp-screen"
            sandbox="allow-scripts" referrerPolicy="no-referrer" width={p.width} height={p.height} srcDoc={frameDocument(p.html, p)} data-testid="screen-frame"
          />
        </div>
      </div>
      {controls.length > 0 && (
        <div className="aw-sp-btns" role="group" aria-label="Simulated buttons">
          {controls.map((c) => <button key={c.id} type="button" className="btn" onClick={() => press(c.id)}>{c.label}</button>)}
        </div>
      )}
      <div className="aw-sp-meta">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRun((n) => n + 1)}>Restart preview</button>
        <span className={`badge ${p.status === "draft" ? "" : "badge-ok"}`} data-testid="screen-status">{STATUS[p.status]}</span>
      </div>
      <p className="hint aw-sp-note">Simulated preview of the idea. It is not firmware and does not touch any hardware. Buttons here are simulated. You compile and upload firmware yourself.{p.file ? ` File: ${p.file}` : ""}</p>
    </div>
  );
}
