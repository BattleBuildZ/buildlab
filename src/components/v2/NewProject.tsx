"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createProjectV2 } from "@/app/(v2)/v2/actions";
import { ErrorLine, useRun } from "@/components/project/ui";
import { PRESETS, PRESET_LABEL, type Preset } from "@/lib/v2/features";
import { TEMPLATES } from "@/lib/v2/templates";

// Asks for a name and nothing else. Project type, templates and imports are optional.
export default function NewProject({ canWrite }: { canWrite: boolean }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<Preset[]>([]);
  const [start, setStart] = useState<"blank" | "template" | "import">("blank");
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [more, setMore] = useState(false);
  const toggle = (p: Preset) => setPresets((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => createProjectV2({ name, presets, start, templateId: start === "template" ? templateId : undefined }), (d) => {
      if (d) router.push(d.next === "import" ? `/v2/projects/${d.id}/build/import` : `/v2/projects/${d.id}`);
    });
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <div className="field">
        <label htmlFor="v2-name">Project name</label>
        <input id="v2-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" placeholder="For example: Plywood stool" required />
      </div>
      <div>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Hide options" : "Options: project type, template or import"}</button>
      </div>
      {more && (
        <div className="stack">
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">Project type (optional, you can change it later)</legend>
            <div className="chips">
              {PRESETS.map((p) => (
                <label key={p} className="inline-check"><input type="checkbox" checked={presets.includes(p)} onChange={() => toggle(p)} /> {PRESET_LABEL[p]}</label>
              ))}
            </div>
          </fieldset>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">Start</legend>
            <div className="chips">
              <label className="inline-check"><input type="radio" name="start" checked={start === "blank"} onChange={() => setStart("blank")} /> Blank</label>
              <label className="inline-check"><input type="radio" name="start" checked={start === "template"} onChange={() => setStart("template")} /> From a template</label>
              <label className="inline-check"><input type="radio" name="start" checked={start === "import"} onChange={() => setStart("import")} /> Import a guide</label>
            </div>
            {start === "template" && (
              <select className="select" aria-label="Template" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            )}
          </fieldset>
        </div>
      )}
      <ErrorLine error={error} />
      <div className="row">
        <button className="btn btn-primary" disabled={pending || !canWrite || !name.trim()}>{pending ? "Creating…" : "Create project"}</button>
        {!canWrite && <span className="hint">This preview is read-only, so projects cannot be created here.</span>}
      </div>
    </form>
  );
}
