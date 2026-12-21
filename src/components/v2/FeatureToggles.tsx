"use client";

import { useState } from "react";
import { setProjectFeatures } from "@/app/(v2)/v2/actions";
import { ErrorLine, useRun } from "@/components/project/ui";
import { FEATURE_LABEL, OPTIONAL_FEATURES, PRESETS, PRESET_LABEL, featuresForPresets, type Feature, type Preset } from "@/lib/v2/features";

// Hide or show workspaces. Hiding only removes the tab. The data stays.
export default function FeatureToggles({ projectId, presets: p0, features: f0, canWrite }: { projectId: string; presets: Preset[]; features: Feature[]; canWrite: boolean }) {
  const { pending, error, run } = useRun();
  const [presets, setPresets] = useState(p0);
  const [features, setFeatures] = useState(f0);
  const [saved, setSaved] = useState(false);
  const save = (np: Preset[], nf: Feature[]) => { setSaved(false); run(() => setProjectFeatures(projectId, np, nf), () => setSaved(true)); };
  return (
    <div className="stack">
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Project type</legend>
        <div className="chips">
          {PRESETS.map((x) => (
            <label key={x} className="inline-check">
              <input type="checkbox" disabled={pending || !canWrite} checked={presets.includes(x)} onChange={() => {
                const np = presets.includes(x) ? presets.filter((y) => y !== x) : [...presets, x];
                const nf = [...new Set([...features, ...featuresForPresets([x])])] as Feature[];
                const keep = presets.includes(x) ? features : nf;
                setPresets(np); setFeatures(keep); save(np, keep);
              }} /> {PRESET_LABEL[x]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Workspaces shown</legend>
        <div className="chips">
          {OPTIONAL_FEATURES.map((f) => (
            <label key={f} className="inline-check">
              <input type="checkbox" disabled={pending || !canWrite} checked={features.includes(f)} onChange={() => { const nf = features.includes(f) ? features.filter((y) => y !== f) : [...features, f]; setFeatures(nf); save(presets, nf); }} /> {FEATURE_LABEL[f]}
            </label>
          ))}
        </div>
        <p className="hint">Overview, Build and Files are always shown. Hiding a workspace does not delete anything in it.</p>
      </fieldset>
      <ErrorLine error={error} />
      {saved && !error && <p className="v2-saved" role="status">Saved.</p>}
    </div>
  );
}
