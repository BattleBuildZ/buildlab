import Link from "next/link";
import { notFound } from "next/navigation";
import { HardwareTracker } from "@/components/modules/Hardware";
import ModulesNav, { SetupNotice } from "@/components/modules/Nav";
import { loadModules, loadParts } from "@/lib/server/modules-data";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Master hardware list" };

export default async function HardwarePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const [mods, parts] = await Promise.all([loadModules(supabase, id), loadParts(supabase, id)]);
  return (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / <Link href={`/projects/${id}`}>{project.name}</Link> / Master hardware list</div>
      <div className="page-head"><div><h1>Master hardware list</h1><p className="lede">Every component for {project.name}, once. A part shared by several modules is counted once in the budget.</p></div></div>
      <ModulesNav projectId={id} current="hardware" />
      {!mods.ok ? <SetupNotice message={mods.error} /> : !parts.ok ? <SetupNotice message={parts.error} /> : <HardwareTracker projectId={id} parts={parts.data} modules={mods.data.map(({ id: i, key, name }) => ({ id: i, key, name }))} />}
    </>
  );
}
