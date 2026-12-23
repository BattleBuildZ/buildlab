"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBuildProject } from "@/lib/actions/build";
import { ErrorLine, useRun } from "@/components/project/ui";
import { PRESETS, PRESET_LABEL, type Preset } from "@/lib/build/features";
import { TEMPLATES } from "@/lib/build/templates";
import { MAX_ACTIVE } from "@/lib/projects";

// Asks for a name and nothing else. Project type, templates and imports are optional.
export default function NewProject({ activeNames }: { activeNames: string[] }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<Preset[]>([]);
  const [start, setStart] = useState<"blank" | "template" | "import">("blank");
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [more, setMore] = useState(false);
  const full = activeNames.length >= MAX_ACTIVE;
  const [stage, setStage] = useState<"backlog" | "active">("backlog");
  const toggle = (p: Preset) => setPresets((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => createBuildProject({ name, presets, start, stage: full ? "backlog" : stage, templateId: start === "template" ? templateId : undefined }), (d) => {
      if (d) router.push(d.next === "import" ? `/projects/${d.id}/build/import` : `/projects/${d.id}`);
    });
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <div className="field">
        <label htmlFor="bl-name">Project name</label>
        <input id="bl-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" placeholder="For example: Plywood stool" required />
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Create it as</legend>
        <div className="chips">
          <label className="inline-check"><input type="radio" name="stage" checked={stage === "backlog" || full} onChange={() => setStage("backlog")} /> Backlog (locked: plan it now, start building later)</label>
          <label className="inline-check"><input type="radio" name="stage" checked={stage === "active" && !full} disabled={full} onChange={() => setStage("active")} /> Active (starts now, uses 1 of {MAX_ACTIVE} slots)</label>
        </div>
        <p className="hint">{full ? `All ${MAX_ACTIVE} active slots are taken (${activeNames.join(", ")}), so this one is created in Backlog. Complete or move a project to Backlog to free a slot.` : `${activeNames.length} of ${MAX_ACTIVE} slots are used. Once all ${MAX_ACTIVE} are taken, no other project can be started.`}</p>
      </fieldset>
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
        <button className="btn btn-primary" disabled={pending || !name.trim()}>{pending ? "Creating…" : "Create project"}</button>
      </div>
    </form>
  );
}
