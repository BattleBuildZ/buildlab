"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ErrorLine, useRun } from "@/components/project/ui";
import { addProjectFile } from "@/lib/actions/project-files";
import { createProjectFromIdea } from "@/lib/actions/idea";
import { assistantHref } from "@/lib/ai/assistant-route";
import { uploadKindFor } from "@/lib/idea";
import { discardUpload, uploadProjectFile } from "@/lib/upload";
import { sendToAssistant } from "@/lib/workspace-store";
import { Icon } from "./icons";
import NewProject from "./NewProject";

// "What are we building today?" Talk first: the first message creates a Planning project, attachments are saved to its Files,
// and the Assistant opens with the message already sent. No form to fill in. A blank project is the quiet second choice.
export default function IdeaComposer({ activeNames, ai }: { activeNames: string[]; ai: boolean }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [created, setCreated] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const ready = text.trim().length > 0 || files.length > 0;

  function go(e?: React.FormEvent) {
    e?.preventDefault();
    if (!ready || pending) return;
    setProblems([]);
    run(async () => {
      const made = await createProjectFromIdea({ text, firstFile: files[0]?.name ?? null });
      if (!made.ok) return { ok: false as const, error: made.error };
      const { id } = made.data!;
      const failed: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setProgress(`Saving ${i + 1} of ${files.length}: ${f.name}`);
        const kind = uploadKindFor(f);
        const up = await uploadProjectFile(id, f, { mode: "document", optimize: kind === "piece_image" });
        if (!up.ok) { failed.push(up.error); continue; }
        const r = await addProjectFile(id, { kind, ...up.meta }, "");
        if (!r.ok) { await discardUpload(up.meta); failed.push(`${f.name}: ${r.error}`); }
      }
      setProgress(null);
      return { ok: true as const, data: { id, failed } };
    }, (d) => {
      if (!d) return;
      if (d.failed.length > 0) { setProblems(d.failed); setCreated(d.id); return; }   // stay here so the reason can be read
      proceed(d.id);
    });
  }
  // Open the new project: with the Assistant on, send the first message (once, in Suggest mode); otherwise just open the project.
  function proceed(id: string) {
    const named = files.length ? `\n\n(I attached ${files.length === 1 ? "this file" : "these files"} to the project: ${files.map((f) => f.name).join(", ")}.)` : "";
    if (ai && text.trim()) {
      sendToAssistant({ text: (text.trim() + named).slice(0, 4000), mode: "suggest", projectId: id });
      router.push(assistantHref(id, { from: `/projects/${id}` }));
    } else {
      router.push(`/projects/${id}`);
    }
  }

  return (
    <div className="stack idea" data-testid="idea-composer">
      <h1 className="idea-h">What are we building today?</h1>
      <form className="idea-box" onSubmit={go}>
        <label htmlFor="idea-text" className="sr-only">Describe what you want to build</label>
        <textarea id="idea-text" className="input idea-text" rows={5} autoFocus value={text} maxLength={8000} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go(); }}
          placeholder="Describe it in your own words. Paste instructions, links or measurements if you have them." />
        {files.length > 0 && (
          <ul className="idea-files" aria-label="Attachments">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`}><span>{f.name}</span><button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>Remove</button></li>
            ))}
          </ul>
        )}
        <div className="idea-bar">
          <input ref={pick} type="file" multiple hidden onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ""; if (picked.length) setFiles((x) => [...x, ...picked]); }} />
          <button type="button" className="btn" onClick={() => pick.current?.click()}><Icon name="plus" size={16} />Add photos or files</button>
          <span className="hint">Images, PDFs, ZIP archives, models, code. Up to 50 MB each.</span>
          <button type="submit" className="btn btn-primary idea-go" disabled={!ready || pending}>{pending ? "Starting…" : "Start"}</button>
        </div>
        {progress && <p className="hint" role="status">{progress}</p>}
        <ErrorLine error={error} />
        {problems.length > 0 && created && (
          <div className="ws-warn" role="alert">
            <p>The project was created, but some files could not be saved: {problems.join(" ")}</p>
            <div className="card-actions"><button type="button" className="btn btn-primary btn-sm" onClick={() => proceed(created)}>Continue anyway</button><a className="btn btn-sm" href={`/projects/${created}/files`}>Open Files</a></div>
          </div>
        )}
        <p className="hint">{ai ? "This creates a Planning project and the Assistant starts helping right away. Planning projects never use one of your 3 active build slots." : "This creates a Planning project. The Assistant is turned off for this app, so you will land on the project page."}</p>
      </form>
      <details className="idea-manual">
        <summary>Create a blank project manually instead</summary>
        <NewProject activeNames={activeNames} />
      </details>
    </div>
  );
}
