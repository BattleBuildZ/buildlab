"use client";

import { useState } from "react";
import { getFileUrl } from "@/lib/actions/project-files";
import { extOf } from "@/lib/files";
import { ErrorLine, useRun } from "./ui";

// Files a slicer can read. Only these get the Bambu Studio button.
export const MODEL_EXT = ["stl", "3mf", "step", "stp", "obj"];
export const isModelFile = (name: string | null | undefined) => MODEL_EXT.includes(extOf(name ?? ""));

// "Open in Bambu Studio" asks for a short-lived (10 minute) private link and hands it to Bambu Studio through its
// bambustudio:// link. Nothing is made public; the link stops working by itself.
export function BambuButton({ projectId, assetId, filename, className = "btn btn-sm" }: { projectId: string; assetId: string; filename: string; className?: string }) {
  const r = useRun();
  const [sent, setSent] = useState(false);
  if (!isModelFile(filename)) return null;
  function open() {
    setSent(false);
    r.run(async () => {
      const res = await getFileUrl(projectId, assetId, "original", true);
      if (res.ok && res.data) {
        window.location.assign(`bambustudio://open?file=${encodeURIComponent(res.data.url)}`);
        setSent(true);
      }
      return res;
    });
  }
  return (
    <>
      <button type="button" className={className} onClick={open} disabled={r.pending} title="Opens this file in Bambu Studio on this computer. 3MF files open most reliably.">
        {r.pending ? "Opening…" : "Open in Bambu Studio"}
      </button>
      {sent && <span className="hint" role="status" style={{ flexBasis: "100%" }}>Sent to Bambu Studio. If nothing opened, use Download and open the file from your Downloads folder.</span>}
      <ErrorLine error={r.error} />
    </>
  );
}

export function DownloadButton({ projectId, assetId, className = "btn btn-sm" }: { projectId: string; assetId: string; className?: string }) {
  const r = useRun();
  return (
    <>
      <button type="button" className={className} disabled={r.pending} onClick={() => r.run(async () => {
        const res = await getFileUrl(projectId, assetId, "original", true);
        if (res.ok && res.data) window.location.assign(res.data.url);
        return res;
      })}>{r.pending ? "Opening…" : "Download"}</button>
      <ErrorLine error={r.error} />
    </>
  );
}
