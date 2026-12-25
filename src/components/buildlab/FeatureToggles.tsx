"use client";

import { useState } from "react";
import { setProjectFeatures } from "@/lib/actions/build";
import { ErrorLine, useRun } from "@/components/project/ui";
import { Icon, type IconName } from "./icons";
import { FEATURE_LABEL, OPTIONAL_FEATURES, PRESETS, PRESET_LABEL, featuresForPresets, type Feature, type Preset } from "@/lib/build/features";

// How each choice looks: an icon on a pastel square. Looks only: nothing here is stored or changes what a choice does.
const PRESET_LOOK: Record<Preset, { icon: IconName; tone: string }> = {
  woodworking: { icon: "saw", tone: "pink" }, printing: { icon: "printer", tone: "blue" }, electronics: { icon: "chip", tone: "yellow" },
  programming: { icon: "code", tone: "purple" }, mechanical: { icon: "cog", tone: "mint" }, fabrication: { icon: "hammer", tone: "orange" },
};
const FEATURE_ICON: Record<Feature, IconName> = { design: "ruler", components: "parts", wiring: "cable", code: "code", testing: "flask" };

// Hide or show workspaces. Hiding only removes the tab. The data stays.
export default function FeatureToggles({ projectId, presets: p0, features: f0 }: { projectId: string; presets: Preset[]; features: Feature[] }) {
  const { pending, error, run } = useRun();
  const [presets, setPresets] = useState(p0);
  const [features, setFeatures] = useState(f0);
  const [saved, setSaved] = useState(false);
  const save = (np: Preset[], nf: Feature[]) => { setSaved(false); run(() => setProjectFeatures(projectId, np, nf), () => setSaved(true)); };
  return (
    <div className="ps-feat">
      <fieldset className="ps-set">
        <legend className="ps-legend">Project type</legend>
        <div className="ps-tiles ps-tiles-6">
          {PRESETS.map((x) => (
            <label key={x} className="ps-tile" data-checked={presets.includes(x)}>
              <span className={`ps-ico ps-tone-${PRESET_LOOK[x].tone}`}><Icon name={PRESET_LOOK[x].icon} size={22} /></span>
              <input type="checkbox" className="ps-check" disabled={pending} checked={presets.includes(x)} onChange={() => {
                const np = presets.includes(x) ? presets.filter((y) => y !== x) : [...presets, x];
                const nf = [...new Set([...features, ...featuresForPresets([x])])] as Feature[];
                const keep = presets.includes(x) ? features : nf;
                setPresets(np); setFeatures(keep); save(np, keep);
              }} />
              <span className="ps-name">{PRESET_LABEL[x]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="ps-set">
        <legend className="ps-legend">Workspaces shown</legend>
        <div className="ps-tiles ps-tiles-5">
          {OPTIONAL_FEATURES.map((f) => (
            <label key={f} className="ps-tile ps-tile-row" data-checked={features.includes(f)}>
              <span className="ps-fico"><Icon name={FEATURE_ICON[f]} size={22} /></span>
              <span className="ps-name">{FEATURE_LABEL[f]}</span>
              <input type="checkbox" className="ps-check" disabled={pending} checked={features.includes(f)} onChange={() => { const nf = features.includes(f) ? features.filter((y) => y !== f) : [...features, f]; setFeatures(nf); save(presets, nf); }} />
            </label>
          ))}
        </div>
        <p className="hint ps-help">Overview, Build and Files are always shown. Hiding a workspace does not delete anything in it.</p>
      </fieldset>
      <ErrorLine error={error} />
      {saved && !error && <p className="bl-saved" role="status">Saved.</p>}
    </div>
  );
}
