import Link from "next/link";
import { notFound } from "next/navigation";
import CutListSection from "@/components/project/CutListSection";
import DesignsSection, { type AttachedDesign } from "@/components/project/DesignsSection";
import DeleteProjectButton from "@/components/DeleteProjectButton";
import EditProjectButton from "@/components/project/EditProjectButton";
import FilesPanel from "@/components/project/FilesPanel";
import HardwareSection from "@/components/project/HardwareSection";
import PrintSection from "@/components/project/PrintSection";
import StepsSection from "@/components/project/StepsSection";
import Summary from "@/components/project/Summary";
import { FABRICATION_BADGE, FABRICATION_LABEL, STATUS_LABEL, type FabricationType } from "@/lib/fabrication";
import type { Asset, Assembly, CutItem, Hardware, Phase, PrintPart, Step } from "@/lib/project-types";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) return { title: "Project" };
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("name").eq("id", id).is("deleted_at", null).maybeSingle();
  return { title: data?.name ?? "Project" };
}

export default async function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id,name,description,type,status,thumbnail_asset_id")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!project) notFound();

  const [asm, cut, hw0, ph, st, pp, as] = await Promise.all([
    supabase.from("assemblies").select("id,name,fabrication_type,sort_order").eq("project_id", id).order("sort_order"),
    supabase
      .from("cut_list_items")
      .select("id,assembly_id,name,material,quantity,fabrication_note,product_url,needs_review,review_note,sort_order,cut_item_dimensions(id,label,mm,inch,sort_order),cut_units(id,unit_index,completed_at)")
      .eq("project_id", id)
      .order("sort_order")
      .order("created_at"),
    supabase.from("hardware_items").select("id,name,quantity_required,quantity_acquired,notes,product_url,is_ready,sort_order,unit_price").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_phases").select("id,name,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_steps").select("id,phase_id,title,instructions,completed_at,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase
      .from("print_parts")
      .select("id,name,quantity,material,infill,supports,orientation,notes,completed_at,sort_order,print_files(id,kind,url,asset_id,filename,project_assets(id,size_bytes)),print_part_cut_items(cut_list_item_id)")
      .eq("project_id", id)
      .order("sort_order")
      .order("created_at"),
    supabase
      .from("project_assets")
      .select("id,kind,original_filename,mime_type,size_bytes,display_path,storage_path,width_px,height_px,created_at")
      .eq("project_id", id)
      .neq("kind", "print_file")
      .order("created_at", { ascending: false }),
  ]);
  // Before migration 0009 there is no unit_price column: read the hardware without it rather than breaking the page.
  const hw = hw0.error && (hw0.error.code === "42703" || /unit_price/i.test(hw0.error.message))
    ? await supabase.from("hardware_items").select("id,name,quantity_required,quantity_acquired,notes,product_url,is_ready,sort_order").eq("project_id", id).order("sort_order").order("created_at")
    : hw0;
  const failed = [asm, cut, hw, ph, st, pp, as].find((r) => r.error);
  if (failed?.error) return <div className="error" role="alert">Could not load this project: {failed.error.message}</div>;

  const assemblies = (asm.data ?? []) as Assembly[];
  const cutItems = (cut.data ?? []) as unknown as CutItem[];
  const hardware = (hw.data ?? []) as Hardware[];
  const phases = (ph.data ?? []) as Phase[];
  const steps = (st.data ?? []) as Step[];
  const printParts = (pp.data ?? []) as unknown as PrintPart[];
  const rawAssets = (as.data ?? []) as Omit<Asset, "previewUrl">[];
  // Small signed links for image previews (the ~640 px copy when there is one).
  const previewPaths = rawAssets.filter((a) => String(a.mime_type ?? "").startsWith("image/")).map((a) => a.display_path ?? a.storage_path);
  const signed = previewPaths.length ? await supabase.storage.from("project-files").createSignedUrls(previewPaths, 3600) : { data: [] };
  const urlByPath = new Map((signed.data ?? []).map((u) => [u.path ?? "", u.signedUrl]));
  const assets: Asset[] = rawAssets.map((a) => ({ ...a, previewUrl: urlByPath.get(a.display_path ?? a.storage_path) ?? null }));
  const heroUrl = assets.find((a) => a.id === project.thumbnail_asset_id)?.previewUrl ?? null;

  // Which rows came from the 3D model. Read separately and tolerantly: before migration 0004 these columns do not exist,
  // and the project page must keep working exactly as before.
  const [mc, mp, mf] = await Promise.all([
    supabase.from("cut_list_items").select("id").eq("project_id", id).not("model_key", "is", null),
    supabase.from("print_parts").select("id,model_note,model_key").eq("project_id", id).or("model_key.not.is.null,model_note.not.is.null"),
    supabase.from("print_files").select("id,print_parts!inner(project_id)").eq("print_parts.project_id", id).not("model_hash", "is", null),
  ]);
  // Designs attached from the separate 3D design tool, and the print parts they made. Also tolerant: before migration 0005
  // these do not exist and the page simply shows nothing extra.
  const [ds, dp] = await Promise.all([
    supabase.from("designs").select("id,name,updated_at").eq("project_id", id).order("updated_at", { ascending: false }),
    supabase.from("print_parts").select("id,design_id,design_note").eq("project_id", id).or("design_id.not.is.null,design_note.not.is.null"),
  ]);
  // Electronics project details, if this project has them. Tolerant like the reads above: before migration 0007 the table is absent.
  const el = await supabase.from("electronics_projects").select("code").eq("project_id", id).maybeSingle();
  const elecCode = el.error ? null : ((el.data?.code as string | undefined) ?? null);
  // Modules (migration 0010). Tolerant: before it the table is missing and the page simply shows no module link.
  const mcount = await supabase.from("project_modules").select("id", { count: "exact", head: true }).eq("project_id", id);
  const moduleCount = mcount.error ? 0 : (mcount.count ?? 0);
  const designs: AttachedDesign[] | null = ds.error ? null : (ds.data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, updated: r.updated_at as string }));
  const designParts = dp.error ? [] : (dp.data ?? []);
  const modelItemIds = mc.error ? [] : (mc.data ?? []).map((r) => r.id as string);
  const modelInfo = mp.error && dp.error
    ? undefined
    : {
        partIds: mp.error ? [] : (mp.data ?? []).filter((r) => r.model_key).map((r) => r.id as string),
        designPartIds: designParts.filter((r) => r.design_id).map((r) => r.id as string),
        notes: {
          ...Object.fromEntries((mp.error ? [] : mp.data ?? []).filter((r) => r.model_note).map((r) => [r.id as string, r.model_note as string])),
          ...Object.fromEntries(designParts.filter((r) => r.design_note).map((r) => [r.id as string, r.design_note as string])),
        },
        generatedFileIds: mf.error ? [] : (mf.data ?? []).map((r) => r.id as string),
      };

  const types = [...new Set(assemblies.map((a) => a.fabrication_type as FabricationType))];
  const hasPrinting = types.includes("3d_printing");
  const openCut = cutItems.some((i) => i.cut_units.some((u) => !u.completed_at));

  return (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / {project.name}</div>
      <div className="page-head">
        <div className="row" style={{ alignItems: "flex-start", gap: 16, flexWrap: "nowrap" }}>
         {heroUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="thumb-hero" src={heroUrl} alt={`Photo of ${project.name}`} />
         )}
        <div>
          <h1>{project.name}</h1>
          {project.description && <p className="lede">{project.description}</p>}
          <div className="row" style={{ marginTop: 10 }}>
            <span className="badge badge-type">{project.type === "sourced" ? "Sourced" : "Custom"}</span>
            <span className="badge badge-type">{STATUS_LABEL[project.status] ?? project.status}</span>
            {types.map((t) => (
              <span key={t} className={`badge ${FABRICATION_BADGE[t]}`}>{FABRICATION_LABEL[t]}</span>
            ))}
            {moduleCount > 0 ? <Link className="badge badge-type" href={`/projects/${project.id}/modules`}>{moduleCount} modules · hardware, sequence, review</Link> : null}
            {elecCode ? <Link className="badge badge-type" href={`/electronics/projects/${project.id}`}>{elecCode} · Experiments and components</Link> : null}
          </div>
        </div>
        </div>
        <div className="row no-print">
          <EditProjectButton id={project.id} name={project.name} description={project.description} status={project.status} />
          <DeleteProjectButton id={project.id} name={project.name} redirectTo="/projects" />
        </div>
      </div>

      <nav className="jump no-print" aria-label="Project sections">
        <a href="#summary">Summary</a>
        <a href="#hardware">Hardware &amp; Fasteners</a>
        <a href="#cut-list">Cut List</a>
        {hasPrinting && <a href="#print">Print Checklist</a>}
        <a href="#steps">Build Steps</a>
        {designs ? <a href="#designs">3D Designs</a> : null}
        {moduleCount > 0 ? <Link href={`/projects/${project.id}/modules`}>Modules</Link> : null}
        {/dust/i.test(project.name) ? <Link href={`/projects/${project.id}/updates/dust-selector-uno-v2`}>Update specs</Link> : null}
        <Link href={`/projects/${project.id}/workbench`}>Workbench</Link>
      </nav>

      <div className="stack">
        <Summary
          cut={cutItems}
          hardware={hardware}
          steps={steps}
          printTotal={printParts.length}
          printDone={printParts.filter((p) => p.completed_at).length}
          hasPrinting={hasPrinting}
          hasOpenCutPieces={openCut}
        >
          <FilesPanel projectId={project.id} assets={assets} photoId={project.thumbnail_asset_id} />
        </Summary>
        <HardwareSection projectId={project.id} items={hardware} />
        <CutListSection projectId={project.id} assemblies={assemblies} items={cutItems} modelItemIds={modelItemIds} />
        {hasPrinting && <PrintSection projectId={project.id} parts={printParts} cutItems={cutItems} modelInfo={modelInfo} />}
        {designs ? <DesignsSection designs={designs} /> : null}
        <StepsSection projectId={project.id} phases={phases} steps={steps} />
      </div>
    </>
  );
}
