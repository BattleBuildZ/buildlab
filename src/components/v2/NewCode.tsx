"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createCodeResource } from "@/app/(v2)/v2/actions";
import { ErrorLine, useRun } from "@/components/project/ui";

export default function NewCode({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const router = useRouter();
  const r = useRun();
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [body, setBody] = useState("");
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); r.run(() => createCodeResource(projectId, { title, path: path || undefined, body: body || undefined }), (d) => d && router.push(`/v2/projects/${projectId}/code/${d.id}`)); }}>
      <h2>New code file</h2>
      <div className="row">
        <div className="field" style={{ flex: 1, minWidth: 200 }}><label htmlFor="nc-title">Name</label><input id="nc-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="DustPorts.ino" /></div>
        <div className="field" style={{ flex: 1, minWidth: 200 }}><label htmlFor="nc-path">File path (optional)</label><input id="nc-path" className="input" value={path} onChange={(e) => setPath(e.target.value)} maxLength={300} placeholder="sketches/DustPorts.ino" /></div>
      </div>
      <div className="field"><label htmlFor="nc-body">Code (optional, paste it here)</label><textarea id="nc-body" className="textarea v2-code" style={{ minHeight: 160 }} spellCheck={false} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <div className="row"><button className="btn btn-primary" disabled={!canWrite || r.pending || !title.trim()}>{r.pending ? "Creating…" : "Create"}</button></div>
      <ErrorLine error={r.error} />
    </form>
  );
}
