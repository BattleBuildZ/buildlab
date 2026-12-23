"use client";

import { Icon } from "../icons";
import { setWorkspaceOpen, useWorkspaceOpen } from "@/lib/workspace-store";

// Opens the AI workspace from a project screen. Shown on every project tab.
export default function AskAssistant() {
  const open = useWorkspaceOpen();
  return (
    <button type="button" className="btn btn-sm bl-ask" aria-expanded={open} aria-controls="ai-panel" onClick={() => setWorkspaceOpen(!open)}>
      <Icon name="chip" size={16} /> {open ? "Close assistant" : "Ask the Assistant"}
    </button>
  );
}
