"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { setWorkspaceOpen, setWorkspaceSlot } from "@/lib/workspace-store";
import ModeSwitch from "../ModeSwitch";
import { Icon } from "../icons";

// The full-screen Assistant page. The assistant itself (chat, proposals, views) is the one mounted for the whole app;
// this page opens it and gives it the whole screen below a slim bar with the way back.
export default function AssistantShell({ projectId, projectName, back }: { projectId: string; projectName: string; back: string }) {
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setWorkspaceSlot(slot.current);
    setWorkspaceOpen(true);
    return () => { setWorkspaceOpen(false); setWorkspaceSlot(null); };
  }, []);
  return (
    <div className="aw-shell">
      <header className="aw-shell-bar">
        <Link className="btn btn-sm" href="/projects" aria-label="Back to Projects"><Icon name="chevron" size={16} /> Projects</Link>
        <strong className="aw-shell-name">{projectName}</strong>
        <ModeSwitch projectId={projectId} active="assistant" back={back} />
      </header>
      <div ref={slot} className="aw-slot aw-full" />
    </div>
  );
}
