"use client";

import Link from "next/link";
import { useId, useState } from "react";
import ProgressCounter from "./ProgressCounter";
import { Status } from "./StatusIcon";

export type CheckTile = {
  id: string;
  label: string;
  group: string;
  done: boolean;
  sub?: string;
  href?: string; // set for tiles that open somewhere else instead of selecting in place
};

// Persistent progress strip. It scrolls sideways inside its own box, so a long list never widens the page, and it
// can be collapsed. Tiles select an item in the inspector, or link to the section that owns it.
export default function ChecklistStrip({ tiles, selectedId, onSelect, done, total, countLabel }: { tiles: CheckTile[]; selectedId: string | null; onSelect: (id: string) => void; done: number; total: number; countLabel: string }) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  const groups: { name: string; tiles: CheckTile[] }[] = [];
  for (const t of tiles) {
    const g = groups.find((x) => x.name === t.group);
    if (g) g.tiles.push(t);
    else groups.push({ name: t.group, tiles: [t] });
  }
  return (
    <section className="ws-check" aria-label="Checklist">
      <div className="ws-check-head">
        <div className="row" style={{ gap: 14 }}>
          <span className="ws-label">03 / Checklist</span>
          <ProgressCounter done={done} total={total} label={countLabel} />
        </div>
        <button type="button" className="ws-btn ws-btn-sm" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
          {open ? "Collapse" : "Expand"}
        </button>
      </div>
      {open && (
        <div id={bodyId} className="ws-check-scroll" tabIndex={0} role="group" aria-label="Checklist items, scrolls sideways">
          {tiles.length === 0 ? (
            <p className="ws-count-empty" style={{ padding: "10px 14px", margin: 0 }}>Nothing to check off yet. Add hardware or build steps to this project.</p>
          ) : (
            groups.map((g) => (
              <div className="ws-check-group" key={g.name}>
                <span className="ws-label">{g.name}</span>
                <div className="ws-check-tiles">
                  {g.tiles.map((t) => {
                    const inner = (
                      <>
                        <b>{t.label}</b>
                        {t.sub ? <span className="ws-tile-sub ws-num" style={{ fontSize: 11 }}>{t.sub}</span> : null}
                        <Status kind={t.done ? "done" : "todo"} />
                      </>
                    );
                    return t.href ? (
                      <Link key={t.id} href={t.href} className="ws-ctile" data-done={t.done ? "true" : "false"}>{inner}</Link>
                    ) : (
                      <button key={t.id} type="button" className="ws-ctile" data-done={t.done ? "true" : "false"} aria-pressed={selectedId === t.id} onClick={() => onSelect(t.id)}>{inner}</button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
