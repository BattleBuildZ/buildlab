"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { assistantHref, modeForPath } from "@/lib/ai/assistant-route";
import { Icon } from "./icons";

// Assistant / Project, side by side in the project header. Same project, same records: only the screen changes.
// From a project page, Assistant opens with the matching tool (wiring page -> Wiring, code page -> Code, and so on) and Project returns to where you were.
export default function ModeSwitch({ projectId, active, back }: { projectId: string; active: "assistant" | "project"; back?: string }) {
  const path = usePathname();
  const assistant = active === "assistant" ? null : assistantHref(projectId, { from: path, mode: modeForPath(projectId, path) });
  const project = active === "project" ? null : back ?? `/projects/${projectId}`;
  return (
    <nav className="mode-switch" aria-label="Project mode">
      {assistant === null
        ? <span className="mode-seg is-on" aria-current="page"><Icon name="sparkle" size={16} />Assistant</span>
        : <Link className="mode-seg" href={assistant}><Icon name="sparkle" size={16} />Assistant</Link>}
      {project === null
        ? <span className="mode-seg is-on" aria-current="page"><Icon name="list" size={16} />Project</span>
        : <Link className="mode-seg" href={project} aria-label="Project mode (back to the project)"><Icon name="list" size={16} />Project</Link>}
    </nav>
  );
}
