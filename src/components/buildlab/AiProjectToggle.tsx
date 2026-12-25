"use client";

import { useState } from "react";
import { aiSetProject } from "@/lib/actions/ai";
import { ErrorLine, useRun } from "@/components/project/ui";
import { Icon } from "./icons";

export default function AiProjectToggle({ projectId, enabled: e0 }: { projectId: string; enabled: boolean }) {
  const { pending, error, run } = useRun();
  const [enabled, setEnabled] = useState(e0);
  return (
    <div className="ps-row">
      <span className="ps-rico ps-tone-mint"><Icon name="bot" size={24} /></span>
      <div className="ps-rtext">
        <h3 id="aip" className="ps-rhead">Build Assistant</h3>
        <p className="hint">Turning it off hides the assistant for this project and keeps its conversations. Nothing else in the project changes.</p>
        <ErrorLine error={error} />
      </div>
      <label className="ps-switch" data-on={enabled}>
        <input type="checkbox" role="switch" aria-label="Allow the assistant in this project" checked={enabled} disabled={pending} onChange={(e) => { const v = e.target.checked; setEnabled(v); run(() => aiSetProject(projectId, v), undefined); }} />
        <span className="ps-knob" aria-hidden="true" />
      </label>
    </div>
  );
}
