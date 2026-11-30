"use client";

import { useState } from "react";
import { addExperiment } from "@/app/(app)/electronics/projects/actions";
import { ErrorLine, useRun } from "../project/ui";

export default function NewExperiment({ projectId }: { projectId: string }) {
  const { pending, error, run } = useRun();
  const [name, setName] = useState("");
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); run(() => addExperiment(projectId, name), () => setName("")); }}>
      <input className="input" style={{ flex: 1, minWidth: 220 }} aria-label="New experiment name" placeholder="Name a new experiment" maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="btn" disabled={pending || !name.trim()}>Add experiment</button>
      <ErrorLine error={error} />
    </form>
  );
}
