import Link from "next/link";
import { notFound } from "next/navigation";
import DustUpdate from "@/components/updates/DustUpdate";
import { buildPlan } from "@/lib/server/dust-update";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Update specs: Dust Collection" };

export default async function DustUpdatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const plan = await buildPlan(supabase, id);
  return (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / <Link href={`/projects/${id}`}>{project.name}</Link> / Update specs</div>
      <div className="page-head"><div><h1>Update specs</h1><p className="lede">Revision dust-selector-uno-v2 for {project.name}. Look over what it will do, then apply it. It is safe to run again: nothing is duplicated and your own edits stay.</p></div></div>
      {"error" in plan ? <div className="notice" role="status">{plan.error}</div> : <DustUpdate view={plan.view} />}
    </>
  );
}
