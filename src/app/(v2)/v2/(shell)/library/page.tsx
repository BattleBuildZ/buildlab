import Link from "next/link";
import { TEMPLATES } from "@/lib/v2/templates";

export const metadata = { title: "Library" };

export default function Library() {
  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Library</h1><p className="hint">Templates you can start a project from. Nothing here is added to your account until you choose it.</p></div></div>
      <div className="grid">
        {TEMPLATES.map((t) => (
          <div key={t.id} className="card stack">
            <strong>{t.title}</strong>
            <span className="hint">{t.summary}</span>
            <span className="hint">{t.doc.steps.length} steps · {t.doc.resources.length} linked items{Object.keys(t.files).length ? ` · includes ${Object.keys(t.files).map((f) => f.split("/").pop()).join(", ")}` : ""}</span>
            <Link className="btn btn-primary" href="/v2/projects">Start a project from this</Link>
          </div>
        ))}
      </div>
      <p className="hint">To use a template in a project you already have, open its Build tab and choose “Use template”.</p>
    </div>
  );
}
