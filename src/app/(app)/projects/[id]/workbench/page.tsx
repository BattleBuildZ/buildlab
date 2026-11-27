import "@/app/workspace.css";
import { notFound } from "next/navigation";
import WorkbenchClient from "@/components/project/WorkbenchClient";
import type { RefImage } from "@/components/workspace";
import type { FabricationType } from "@/lib/fabrication";
import type { CutItem, Hardware, Phase, Step } from "@/lib/project-types";
import { emptyModel } from "@/lib/model/types";
import { loadModel } from "@/lib/server/model-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) return { title: "Workbench" };
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("name").eq("id", id).is("deleted_at", null).maybeSingle();
  return { title: data?.name ? `${data.name} · Workbench` : "Workbench" };
}

export default async function WorkbenchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("id,name,type,status").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!project) notFound();

  const [asm, hw, ph, st, cut, pp, as] = await Promise.all([
    supabase.from("assemblies").select("fabrication_type").eq("project_id", id),
    supabase.from("hardware_items").select("id,name,quantity_required,quantity_acquired,notes,product_url,is_ready,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_phases").select("id,name,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_steps").select("id,phase_id,title,instructions,completed_at,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("cut_list_items").select("id,cut_units(id,completed_at)").eq("project_id", id),
    supabase.from("print_parts").select("id,name,completed_at").eq("project_id", id).order("sort_order").order("created_at"),
    supabase
      .from("project_assets")
      .select("id,kind,original_filename,mime_type,display_path,storage_path,created_at")
      .eq("project_id", id)
      .neq("kind", "print_file")
      .order("created_at", { ascending: false })
      .limit(24),
  ]);
  const failed = [asm, hw, ph, st, cut, pp, as].find((r) => r.error);
  if (failed?.error) return <div className="error" role="alert">Could not load this workbench: {failed.error.message}</div>;

  const model = await loadModel(supabase, id);

  const types = [...new Set((asm.data ?? []).map((a) => a.fabrication_type as FabricationType))];
  const hasPrinting = types.includes("3d_printing");

  const imgs = (as.data ?? []).filter((a) => String(a.mime_type ?? "").startsWith("image/"));
  const paths = [...new Set(imgs.flatMap((a) => [a.storage_path as string, (a.display_path as string | null) ?? (a.storage_path as string)]))];
  const signed = paths.length ? await supabase.storage.from("project-files").createSignedUrls(paths, 3600) : { data: [] };
  const url = new Map((signed.data ?? []).map((u) => [u.path ?? "", u.signedUrl]));
  const images: RefImage[] = imgs
    .map((a) => ({ id: a.id as string, title: a.original_filename as string, thumbUrl: url.get((a.display_path as string | null) ?? (a.storage_path as string)) ?? null, url: url.get(a.storage_path as string) ?? "" }))
    .filter((i) => i.url);

  return (
    <WorkbenchClient
      project={{ id: project.id as string, name: project.name as string, type: project.type as string, status: project.status as string }}
      types={types}
      hardware={(hw.data ?? []) as Hardware[]}
      phases={(ph.data ?? []) as Phase[]}
      steps={(st.data ?? []) as Step[]}
      cutItems={(cut.data ?? []) as unknown as CutItem[]}
      printParts={(pp.data ?? []) as { id: string; name: string; completed_at: string | null }[]}
      hasPrinting={hasPrinting}
      images={images}
      modelDoc={model.ok ? model.doc : emptyModel()}
      modelRevision={model.ok ? model.revision : 0}
      modelProblem={model.ok ? null : { text: model.error, setup: model.setup }}
    />
  );
}
