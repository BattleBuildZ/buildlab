import "@/app/workspace.css";
import "@/app/design-editor.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DesignEditor from "@/components/design/DesignEditor";
import { designSchema } from "@/lib/design/types";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "3D Design" };

export default async function DesignPage({ params }: PageProps<"/tools/designs/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [d, p] = await Promise.all([
    supabase.from("designs").select("id,name,project_id,doc,revision").eq("id", id).maybeSingle(),
    supabase.from("projects").select("id,name").is("deleted_at", null).order("updated_at", { ascending: false }),
  ]);
  if (d.error) {
    return <p className="notice">3D designs could not be opened: {d.error.message}. If you have not run migration 0005 in Supabase yet, run it, then reload.</p>;
  }
  if (!d.data) notFound();
  const doc = designSchema.safeParse(d.data.doc);
  if (!doc.success) {
    return <p className="error" role="alert">This design could not be read, so it was not opened and nothing was changed. ({doc.error.issues[0]?.message})</p>;
  }
  return (
    <DesignEditor
      designId={d.data.id as string}
      initialName={d.data.name as string}
      initialDoc={doc.data}
      initialRevision={d.data.revision as number}
      initialProjectId={(d.data.project_id as string | null) ?? null}
      projects={(p.data ?? []).map((x) => ({ id: x.id as string, name: x.name as string }))}
    />
  );
}
