"use client";

import { useState } from "react";
import { aiSaveSettings } from "@/app/(v2)/v2/ai-actions";
import { ErrorLine, useRun } from "@/components/project/ui";
import { DEFAULT_MODEL } from "@/lib/ai/providers";
import { LEVELS, LEVEL_LABEL, PROVIDERS, PROVIDER_LABEL, type Level, type ProviderId } from "@/lib/ai/types";

export type AiSettingsProps = { enabled: boolean; provider: ProviderId; model: string; level: Level; limitCents: number; providers: ProviderId[]; spentMicros: number; canWrite: boolean };

export default function AiSettings(s: AiSettingsProps) {
  const { pending, error, run } = useRun();
  const [enabled, setEnabled] = useState(s.enabled);
  const [provider, setProvider] = useState<ProviderId>(s.provider);
  const [model, setModel] = useState(s.model === DEFAULT_MODEL[s.provider] ? "" : s.model);
  const [level, setLevel] = useState<Level>(s.level);
  const [dollars, setDollars] = useState((s.limitCents / 100).toFixed(2));
  const [saved, setSaved] = useState(false);
  const cents = Math.round(Number(dollars) * 100);
  const bad = !Number.isFinite(cents) || cents < 0 || cents > 1_000_000;
  const keyMissing = !s.providers.includes(provider);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); setSaved(false); run(() => aiSaveSettings({ enabled, provider, model, level, limitCents: cents }), () => setSaved(true)); }}>
      <label className="inline-check"><input type="checkbox" checked={enabled} disabled={!s.canWrite} onChange={(e) => setEnabled(e.target.checked)} /> Turn the assistant on</label>
      <div className="field"><label className="label" htmlFor="ai-prov">Provider</label>
        <select id="ai-prov" className="input" value={provider} disabled={!s.canWrite} onChange={(e) => { setProvider(e.target.value as ProviderId); setModel(""); }}>
          {PROVIDERS.filter((p) => p !== "mock" || s.providers.includes("mock")).map((p) => <option key={p} value={p}>{PROVIDER_LABEL[p]}{s.providers.includes(p) ? "" : " (no key on the server)"}</option>)}
        </select>
        {keyMissing && <p className="hint">The server has no API key for this provider. Keys are set in the server environment and are never shown or stored in BuildLab.</p>}
      </div>
      <div className="field"><label className="label" htmlFor="ai-model">Model (optional)</label>
        <input id="ai-model" className="input" value={model} maxLength={100} placeholder={DEFAULT_MODEL[provider]} disabled={!s.canWrite} onChange={(e) => setModel(e.target.value)} />
        <p className="hint">Leave empty to use the default, {DEFAULT_MODEL[provider]}. Check the provider&apos;s current model names before relying on it.</p></div>
      <div className="field"><label className="label" htmlFor="ai-level">Default explanation level</label>
        <select id="ai-level" className="input" value={level} disabled={!s.canWrite} onChange={(e) => setLevel(e.target.value as Level)}>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></div>
      <div className="field"><label className="label" htmlFor="ai-limit">Monthly spending limit (US dollars)</label>
        <input id="ai-limit" className="input" inputMode="decimal" value={dollars} disabled={!s.canWrite} onChange={(e) => setDollars(e.target.value)} aria-invalid={bad} />
        <p className="hint">Used so far this month: ${(s.spentMicros / 1_000_000).toFixed(2)}. Costs are estimates from a built-in price table, not your provider&apos;s bill. The assistant stops before a request that could pass the limit.</p></div>
      <div className="ai-row"><button type="submit" className="btn btn-primary" disabled={pending || bad || !s.canWrite}>{pending ? "Saving…" : "Save assistant settings"}</button>{saved && <span className="v2-saved" role="status">Saved</span>}</div>
      <ErrorLine error={error} />
    </form>
  );
}
