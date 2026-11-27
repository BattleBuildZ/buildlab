"use client";

import Link from "next/link";
import { useState } from "react";
import { Status, type SaveState } from "@/components/workspace";
import type { DesignDoc } from "@/lib/design/types";
import DesignInspector from "./DesignInspector";
import DesignOutputs from "./DesignOutputs";
import DesignSurface from "./DesignSurface";
import { useDesignEditor } from "./useDesignEditor";

type Tab = "body" | "export";

export default function DesignEditor({ designId, initialName, initialDoc, initialRevision, projects, initialProjectId, setupHint }: { designId: string; initialName: string; initialDoc: DesignDoc; initialRevision: number; projects: { id: string; name: string }[]; initialProjectId: string | null; setupHint?: string }) {
  const ed = useDesignEditor({ designId, initialName, initialDoc, initialRevision });
  const [tab, setTab] = useState<Tab>("body");
  const [nameText, setNameText] = useState(ed.name);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [seen, setSeen] = useState(ed.name);
  if (seen !== ed.name) { setSeen(ed.name); setNameText(ed.name); }
  const save: SaveState = ed.save === "error" ? "error" : ed.save === "saving" || ed.dirty ? "saving" : ed.save;

  async function commitName() {
    const n = nameText.trim();
    if (n === ed.name) { setNameErr(null); return; }
    const err = await ed.rename(n);
    if (err) { setNameErr(err); setNameText(ed.name); } else setNameErr(null);
  }

  return (
    <div className="ws">
      <header className="ws-header">
        <nav className="ws-crumbs" aria-label="Breadcrumb"><Link href="/tools/designs">3D Designs</Link> / {ed.name}</nav>
        <div className="ws-header-top">
          <div style={{ minWidth: 0, flex: "1 1 280px" }}>
            <label className="ws-sr" htmlFor="design-name">Design name</label>
            <input
              id="design-name"
              className="input ws-title-input"
              value={nameText}
              maxLength={160}
              onChange={(e) => setNameText(e.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            />
            {nameErr ? <p className="error-inline" role="alert" style={{ margin: "4px 0 0" }}>{nameErr}</p> : null}
          </div>
          <div className="ws-statusbar">
            <span role="status" aria-live="polite">
              {save === "saving" ? <Status kind="info" label="Saving…" /> : save === "saved" ? <Status kind="done" label="Saved on the server" /> : save === "error" ? <Status kind="blocked" label="Not saved" /> : <Status kind="todo" label="No changes yet" />}
            </span>
          </div>
        </div>
        {setupHint ? <p className="notice">{setupHint}</p> : null}
      </header>

      <div className="ws-main">
        <section className="ws-panel" aria-label="Design view">
          <DesignSurface ed={ed} />
        </section>
        <aside className="ws-panel ws-inspector" id="ws-inspector" aria-label="Design details">
          <div className="ws-panel-head">
            <div className="ws-tabs" role="tablist" aria-label="Details">
              <button type="button" role="tab" id="tab-body" aria-selected={tab === "body"} aria-controls="panel-body" onClick={() => setTab("body")}>Body</button>
              <button type="button" role="tab" id="tab-export" aria-selected={tab === "export"} aria-controls="panel-export" onClick={() => setTab("export")}>Export and project</button>
            </div>
          </div>
          <div className="ws-panel-body" role="tabpanel" id={tab === "body" ? "panel-body" : "panel-export"} aria-labelledby={tab === "body" ? "tab-body" : "tab-export"}>
            {tab === "body" ? <DesignInspector ed={ed} /> : <DesignOutputs ed={ed} designId={designId} designName={ed.name} projects={projects} initialProjectId={initialProjectId} />}
          </div>
        </aside>
      </div>
    </div>
  );
}
