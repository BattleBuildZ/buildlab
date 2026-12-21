"use client";

import { useState } from "react";
import { aiSetProject } from "@/lib/actions/ai";
import { ErrorLine, useRun } from "@/components/project/ui";

export default function AiProjectToggle({ projectId, enabled: e0 }: { projectId: string; enabled: boolean }) {
  const { pending, error, run } = useRun();
  const [enabled, setEnabled] = useState(e0);
  return (
    <div className="stack">
      <label className="inline-check"><input type="checkbox" checked={enabled} disabled={pending} onChange={(e) => { const v = e.target.checked; setEnabled(v); run(() => aiSetProject(projectId, v), undefined); }} /> Allow the assistant in this project</label>
      <p className="hint">Turning it off hides the assistant for this project and keeps its conversations. Nothing else in the project changes.</p>
      <ErrorLine error={error} />
    </div>
  );
}
