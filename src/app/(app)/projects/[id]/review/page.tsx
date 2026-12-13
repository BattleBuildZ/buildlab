import Link from "next/link";
import { notFound } from "next/navigation";
import ModulesNav, { SetupNotice } from "@/components/modules/Nav";
import { ReviewList, type ReviewView } from "@/components/modules/Review";
import { isMissing, SETUP } from "@/lib/server/modules-common";
import { loadModules } from "@/lib/server/modules-data";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Review list" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const [mods, rv] = await Promise.all([loadModules(supabase, id), supabase.from("review_items").select("id,module_id,kind,subject,detail,source,resolved_at,resolution,bom_parts(name)").eq("project_id", id).order("sort_order").order("created_at")]);
  if (rv.error && !isMissing(rv.error)) return <div className="error" role="alert">Could not load the review list: {rv.error.message}</div>;
  const items: ReviewView[] = rv.error ? [] : (rv.data ?? []).map((r) => ({ id: r.id as string, moduleId: (r.module_id as string | null) ?? null, partName: ((r.bom_parts as unknown as { name: string } | null)?.name) ?? null, kind: r.kind as ReviewView["kind"], subject: r.subject as string, detail: (r.detail as string | null) ?? null, source: (r.source as string | null) ?? null, resolved: Boolean(r.resolved_at), resolution: (r.resolution as string | null) ?? null }));
  return (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / <Link href={`/projects/${id}`}>{project.name}</Link> / Review</div>
      <div className="page-head"><div><h1>Review list</h1><p className="lede">What the imported information did not settle: missing values, conflicts, assumptions and things on hold. Check each off when you have decided it.</p></div></div>
      <ModulesNav projectId={id} current="review" openReview={items.filter((i) => !i.resolved).length} />
      {rv.error ? <SetupNotice message={SETUP} /> : <ReviewList projectId={id} items={items} modules={mods.ok ? mods.data.map(({ id: i, key, name }) => ({ id: i, key, name })) : []} />}
    </>
  );
}
