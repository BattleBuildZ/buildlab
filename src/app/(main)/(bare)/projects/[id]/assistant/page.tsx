import Link from "next/link";
import { notFound } from "next/navigation";
import AssistantShell from "@/components/buildlab/workspace/AssistantShell";
import { backHref } from "@/lib/ai/assistant-route";
import { aiFlag } from "@/lib/ai/providers";
import { UUID, isSetup, loadBuild } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Assistant" };

// The Assistant as its own full-screen workspace for one project. Reading this page changes nothing.
export default async function AssistantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const b = await loadBuild(await createClient(), id);
  if (!b) notFound();
  const back = backHref(id, typeof sp.from === "string" ? sp.from : null);
  if (isSetup(b) || !aiFlag()) {
    return (
      <div className="stack" style={{ maxWidth: 560, margin: "40px auto", padding: "0 16px" }}>
        <h1>Assistant</h1>
        <p className="hint">{isSetup(b) ? "BuildLab is not set up on this database yet." : "The assistant is switched off on this server."}</p>
        <p><Link href={back}>Back to the project</Link></p>
      </div>
    );
  }
  return <AssistantShell projectId={id} projectName={b.project.name} back={back} />;
}
