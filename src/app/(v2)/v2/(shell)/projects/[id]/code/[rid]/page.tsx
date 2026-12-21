import { notFound } from "next/navigation";
import CodeEditor, { type Backlink } from "@/components/v2/CodeEditor";
import { UUID, isSetup, loadBuild, writeState } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Code" };

export default async function CodeFile({ params, searchParams }: { params: Promise<{ id: string; rid: string }>; searchParams: Promise<{ rev?: string; from?: string; loc?: string }> }) {
  const { id, rid } = await params;
  const sp = await searchParams;
  if (!UUID.test(id) || !UUID.test(rid)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id, { archived: true });
  if (!b || isSetup(b)) return null;
  const res = b.resources.find((r) => r.id === rid);
  if (!res) notFound();
  const { data: revs } = await supabase.from("resource_revisions").select("revision,note,created_at,body").eq("resource_id", rid).order("revision", { ascending: false });
  const rows = revs ?? [];
  const wanted = Number(sp.rev);
  const viewRev = Number.isInteger(wanted) && rows.some((r) => r.revision === wanted) ? wanted : res.currentRevision;
  const body = (key: number) => rows.find((r) => r.revision === key)?.body ?? "";
  const fromStep = sp.from && UUID.test(sp.from) ? b.steps.find((s) => s.id === sp.from) : undefined;
  const backlinks: Backlink[] = b.steps.filter((s) => !s.archived).flatMap((s) => s.blocks.filter((x) => x.resourceId === rid).map((x) => ({ stepId: s.id, stepTitle: s.title, locator: x.locator, captured: x.captured ?? null })));
  return (
    <CodeEditor key={`${rid}:${res.currentRevision}:${viewRev}`} projectId={id} resourceId={rid} title={res.title} path={res.path} current={res.currentRevision}
      revisions={rows.map((r) => ({ revision: r.revision, note: r.note, at: r.created_at }))} viewRev={viewRev} viewBody={viewRev > 0 ? body(viewRev) : ""} prevBody={viewRev > 1 ? body(viewRev - 1) : null}
      body={body(res.currentRevision)} from={fromStep ? { id: fromStep.id, title: fromStep.title } : null} loc={sp.loc ?? null} backlinks={backlinks} canWrite={writeState().allowed} />
  );
}
