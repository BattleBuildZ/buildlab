import "@/app/workspace.css";
import "@/app/design-editor.css";
import { notFound } from "next/navigation";
import DesignEditor from "@/components/design/DesignEditor";
import { designSchema } from "@/lib/design/types";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "3D Design" };

// The one 3D editor, in a focused layout (no second app shell). Back returns to this project's Design tab.
export default async function Page({ params }: { params: Promise<{ id: string; designId: string }> }) {
  const { id, designId } = await params;
  if (!UUID.test(id) || !UUID.test(designId)) notFound();
  const supabase = await createClient();
  const [d, p] = await Promise.all([
    supabase.from("designs").select("id,name,project_id,doc,revision").eq("id", designId).maybeSingle(),
    supabase.from("projects").select("id,name").is("deleted_at", null).order("updated_at", { ascending: false }),
  ]);
  if (d.error) return <p className="notice">3D designs could not be opened: {d.error.message}. If you have not run migration 0005 in Supabase yet, run it, then reload.</p>;
  if (!d.data) notFound();
  const doc = designSchema.safeParse(d.data.doc);
  if (!doc.success) return <p className="error" role="alert">This design could not be read, so it was not opened and nothing was changed. ({doc.error.issues[0]?.message})</p>;
  return (
    <DesignEditor
      designId={d.data.id as string}
      initialName={d.data.name as string}
      initialDoc={doc.data}
      initialRevision={d.data.revision as number}
      initialProjectId={(d.data.project_id as string | null) ?? null}
      projects={(p.data ?? []).map((x) => ({ id: x.id as string, name: x.name as string }))}
      backHref={`/v2/projects/${id}/design`}
      backLabel="Design"
      projectBase="/v2/projects"
    />
  );
}
