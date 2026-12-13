import Link from "next/link";
import { notFound } from "next/navigation";
import ModulesNav, { SetupNotice } from "@/components/modules/Nav";
import Sequence, { type SeqPhase } from "@/components/modules/Sequence";
import { isMissing, SETUP } from "@/lib/server/modules-common";
import { loadModules } from "@/lib/server/modules-data";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Build sequence" };

export default async function SequencePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const mods = await loadModules(supabase, id);
  const [ph, st, dp] = await Promise.all([
    supabase.from("build_phases").select("id,name,completion_criteria,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_steps").select("id,phase_id,module_id,title,instructions,completed_at,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_phase_deps").select("phase_id,depends_on_phase_id").eq("project_id", id),
  ]);
  const failed = [ph, st, dp].find((r) => r.error);
  const missing = failed?.error && isMissing(failed.error);
  if (failed?.error && !missing) return <div className="error" role="alert">Could not load the build sequence: {failed.error.message}</div>;
  const phases: SeqPhase[] = missing ? [] : (ph.data ?? []).map((p) => ({
    id: p.id as string, name: p.name as string, criteria: (p.completion_criteria as string | null) ?? null,
    dependsOn: (dp.data ?? []).filter((d) => d.phase_id === p.id).map((d) => d.depends_on_phase_id as string),
    steps: (st.data ?? []).filter((s) => s.phase_id === p.id).map((s) => ({ id: s.id as string, title: s.title as string, instructions: (s.instructions as string | null) ?? null, done: Boolean(s.completed_at), moduleId: (s.module_id as string | null) ?? null })),
  }));
  return (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / <Link href={`/projects/${id}`}>{project.name}</Link> / Build sequence</div>
      <div className="page-head"><div><h1>Build sequence</h1><p className="lede">Phases in order, each with checkable steps, what it waits on, and when it counts as finished. Steps are the same ones as Build Steps on the project page.</p></div></div>
      <ModulesNav projectId={id} current="sequence" />
      {missing ? <SetupNotice message={SETUP} /> : <Sequence projectId={id} phases={phases} modules={mods.ok ? mods.data.map(({ id: i, key, name }) => ({ id: i, key, name })) : []} />}
    </>
  );
}
