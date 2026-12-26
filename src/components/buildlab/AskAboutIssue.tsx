"use client";

import { useRouter } from "next/navigation";
import { assistantHref } from "@/lib/ai/assistant-route";
import { askAssistant } from "@/lib/workspace-store";

// Opens the Assistant with the issue written into its message box. Nothing is sent until the person presses Send.
export default function AskAboutIssue({ projectId, step, issue }: { projectId: string; step: string; issue: string }) {
  const router = useRouter();
  return (
    <button type="button" className="btn btn-sm" onClick={() => {
      askAssistant(`Help me troubleshoot this problem on the step “${step}”:\n\n${issue}`);
      router.push(assistantHref(projectId, { from: window.location.pathname + window.location.search }));
    }}>Ask the Assistant</button>
  );
}
