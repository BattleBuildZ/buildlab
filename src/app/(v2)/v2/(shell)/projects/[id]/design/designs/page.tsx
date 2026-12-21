import Link from "next/link";
import { notFound } from "next/navigation";
import DesignList, { type DesignListItem } from "@/components/design/DesignList";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "3D Designs" };
const SETUP = "3D designs are not set up yet. Run migration 0005 in the Supabase SQL editor (supabase/migrations/0005_designs.sql), then reload.";

// The same list as classic BuildLab's 3D Designs, opened inside the Design tab. Opening a design goes to the one editor.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const [d, p] = await Promise.all([
    supabase.from("designs").select("id,name,project_id,updated_at").order("updated_at", { ascending: false }),
    supabase.from("projects").select("id,name").is("deleted_at", null),
  ]);
  const missing = d.error && (d.error.code === "42P01" || d.error.code === "PGRST205" || /Could not find the table|does not exist/i.test(d.error.message));
  const names = new Map((p.data ?? []).map((x) => [x.id as string, x.name as string]));
  const items: DesignListItem[] = (d.data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, project: r.project_id ? (names.get(r.project_id as string) ?? null) : null, projectId: (r.project_id as string | null) ?? null, updated: r.updated_at as string }));
  return (
    <div className="stack">
      <p><Link href={`/v2/projects/${id}/design`}>← Design</Link></p>
      {missing ? <p className="notice">{SETUP}</p> : d.error ? <p className="error" role="alert">{d.error.message}</p> : <DesignList items={items} openBase={`/v2/projects/${id}/design/editor`} projectBase="/v2/projects" />}
    </div>
  );
}
