"use client";

import { askAssistant } from "@/lib/workspace-store";

// Opens the Assistant with the issue written into its message box. Nothing is sent until the person presses Send.
export default function AskAboutIssue({ step, issue }: { step: string; issue: string }) {
  return <button type="button" className="btn btn-sm" onClick={() => askAssistant(`Help me troubleshoot this problem on the step “${step}”:\n\n${issue}`)}>Ask the Assistant</button>;
}
