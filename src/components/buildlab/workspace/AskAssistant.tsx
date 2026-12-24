"use client";

import { Icon } from "../icons";
import { setWorkspaceOpen, useWorkspaceOpen } from "@/lib/workspace-store";

// Opens the AI workspace from a project screen. Sits at the right end of the project tabs, so it is on every project tab.
export default function AskAssistant() {
  const open = useWorkspaceOpen();
  return (
    <button type="button" className={`btn btn-primary bl-ask${open ? " is-open" : ""}`} aria-expanded={open} aria-controls="ai-panel" aria-label={open ? "Close assistant" : "Ask the Assistant"} onClick={() => setWorkspaceOpen(!open)}>
      <Icon name="sparkle" size={18} /> <span aria-hidden="true">Assistant</span>
    </button>
  );
}
