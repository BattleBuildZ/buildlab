import { notFound } from "next/navigation";
import FilesPanel from "@/components/project/FilesPanel";
import type { Asset } from "@/lib/project-types";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Files" };

// The same files, storage bucket and upload rules as classic BuildLab.
export default async function Files({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const [p, a] = await Promise.all([
    supabase.from("projects").select("thumbnail_asset_id").eq("id", id).is("deleted_at", null).maybeSingle(),
    supabase.from("project_assets").select("id,kind,original_filename,mime_type,size_bytes,display_path,storage_path,width_px,height_px,created_at").eq("project_id", id).neq("kind", "print_file").order("created_at", { ascending: false }),
  ]);
  if (!p.data) notFound();
  return <FilesPanel projectId={id} assets={(a.data ?? []) as unknown as Asset[]} photoId={p.data.thumbnail_asset_id} />;
}
