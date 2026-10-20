"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type RefImage = { id: string; title: string; thumbUrl: string | null; url: string };
type View = { scale: number; x: number; y: number };

const MIN = 0.1, MAX = 8;

// Zoomable, pannable photo or drawing. Zoom with the buttons, + and -, or Ctrl/Cmd + wheel; pan by dragging
// or with the arrow keys; 0 fits the image. Plain scrolling is left alone so the page never gets trapped.
export default function ReferenceViewer({ images, emptyText }: { images: RefImage[]; emptyText: React.ReactNode }) {
  const [index, setIndex] = useState(0);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const cur = images[Math.min(index, images.length - 1)];

  const fit = useCallback(() => {
    const el = stage.current;
    if (!el || !natural) return;
    const s = Math.min(el.clientWidth / natural.w, el.clientHeight / natural.h);
    setView({ scale: s, x: (el.clientWidth - natural.w * s) / 2, y: (el.clientHeight - natural.h * s) / 2 });
  }, [natural]);

  useEffect(() => { fit(); }, [fit]);
  // The image can finish loading before this component hydrates, so onLoad never fires. Read its size if it is already there.
  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) setNatural((n) => (n && n.w === el.naturalWidth && n.h === el.naturalHeight ? n : { w: el.naturalWidth, h: el.naturalHeight }));
  }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  function zoomTo(next: number, cx?: number, cy?: number) {
    const el = stage.current;
    setView((v) => {
      const s = Math.min(MAX, Math.max(MIN, next));
      const ox = cx ?? (el ? el.clientWidth / 2 : 0);
      const oy = cy ?? (el ? el.clientHeight / 2 : 0);
      const k = s / v.scale;
      return { scale: s, x: ox - (ox - v.x) * k, y: oy - (oy - v.y) * k };
    });
  }
  const zoomBy = (f: number) => zoomTo(view.scale * f);
  const actual = () => zoomTo(1);

  function onKey(e: React.KeyboardEvent) {
    const step = 40;
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomBy(1.25); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomBy(0.8); }
    else if (e.key === "0") { e.preventDefault(); fit(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); setView((v) => ({ ...v, x: v.x + step })); }
    else if (e.key === "ArrowRight") { e.preventDefault(); setView((v) => ({ ...v, x: v.x - step })); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setView((v) => ({ ...v, y: v.y + step })); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setView((v) => ({ ...v, y: v.y - step })); }
  }

  function onWheel(e: React.WheelEvent) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = stage.current?.getBoundingClientRect();
    zoomTo(view.scale * (e.deltaY < 0 ? 1.12 : 0.89), r ? e.clientX - r.left : undefined, r ? e.clientY - r.top : undefined);
  }

  if (images.length === 0 || !cur) {
    return <div className="ws-stage"><div className="ws-stage-empty">{emptyText}</div></div>;
  }

  return (
    <>
      <div className="ws-panel-head" style={{ borderBottom: "1px solid var(--ws-line)" }}>
        <div className="ws-tools" role="toolbar" aria-label="View controls">
          <button type="button" className="ws-tool" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
          <button type="button" className="ws-tool" onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</button>
          <button type="button" className="ws-tool" onClick={fit} aria-label="Fit image to view">Fit</button>
          <button type="button" className="ws-tool" onClick={actual} aria-label="Actual size">1:1</button>
        </div>
        <span className="ws-zoom" aria-live="off">{Math.round(view.scale * 100)}%</span>
      </div>
      {images.length > 1 && (
        <div className="ws-refs" role="group" aria-label="Reference images">
          {images.map((im, i) => (
            <button key={im.id} type="button" className="ws-ref" aria-pressed={i === index} aria-label={`Show ${im.title}`} onClick={() => { setIndex(i); setNatural(null); }}>
              {im.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={im.thumbUrl} alt="" />
              ) : null}
            </button>
          ))}
        </div>
      )}
      <div
        ref={stage}
        className="ws-stage"
        tabIndex={0}
        role="group"
        aria-label={`${cur.title}. Press plus or minus to zoom, arrow keys to move, 0 to fit.`}
        data-pan="true"
        data-dragging={dragging}
        onKeyDown={onKey}
        onWheel={onWheel}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) setView((v) => ({ ...v, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
        }}
        onPointerUp={() => { drag.current = null; setDragging(false); }}
        onPointerCancel={() => { drag.current = null; setDragging(false); }}
      >
        <div className="ws-stage-inner" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={cur.id} ref={imgRef} src={cur.url} alt={cur.title} draggable={false} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        </div>
      </div>
    </>
  );
}
