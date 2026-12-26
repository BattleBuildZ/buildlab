"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "../icons";
import { assistantHref } from "@/lib/ai/assistant-route";

// Opens the full-screen Assistant for this project. Sits at the right end of the project tabs, so it is on every project tab.
export default function AskAssistant({ projectId }: { projectId: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const step = sp.get("step");
  const here = `${path}${sp.toString() ? `?${sp.toString()}` : ""}`;
  return (
    <button type="button" className="btn btn-primary bl-ask" aria-label="Ask the Assistant" onClick={() => router.push(assistantHref(projectId, { from: here, step: step && /^[0-9a-f-]{36}$/i.test(step) ? step : null }))}>
      <Icon name="sparkle" size={18} /> <span aria-hidden="true">Assistant</span>
    </button>
  );
}
