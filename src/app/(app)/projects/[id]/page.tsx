import Link from "next/link";
import { notFound } from "next/navigation";
import CutListSection from "@/components/project/CutListSection";
import DesignsSection from "@/components/project/DesignsSection";
import DeleteProjectButton from "@/components/DeleteProjectButton";
import EditProjectButton from "@/components/project/EditProjectButton";
import FilesPanel from "@/components/project/FilesPanel";
import HardwareSection from "@/components/project/HardwareSection";
import PrintSection from "@/components/project/PrintSection";
import StepsSection from "@/components/project/StepsSection";
import Summary from "@/components/project/Summary";
import { FABRICATION_BADGE, FABRICATION_LABEL, STATUS_LABEL, type FabricationType } from "@/lib/fabrication";
import type { Asset, Hardware, Phase, Step } from "@/lib/project-types";
import { loadDesignTab } from "@/lib/server/design-data";
import { loadHardware } from "@/lib/server/hardware-data";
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

  const [design, hw, ph, st, as] = await Promise.all([
    loadDesignTab(supabase, id),
    loadHardware(supabase, id),
    supabase.from("build_phases").select("id,name,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_steps").select("id,phase_id,title,instructions,completed_at,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase
      .from("project_assets")
      .select("id,kind,original_filename,mime_type,size_bytes,display_path,storage_path,width_px,height_px,created_at")
      .eq("project_id", id)
      .neq("kind", "print_file")
      .order("created_at", { ascending: false }),
  ]);
  const failed = design.error ?? [hw, ph, st, as].find((r) => r.error)?.error?.message ?? null;
  if (design.error !== null || failed) return <div className="error" role="alert">Could not load this project: {failed}</div>;

  const { assemblies, cutItems, printParts, modelItemIds, modelInfo, designs, hasPrinting } = design;
  const hardware = (hw.data ?? []) as Hardware[];
  const phases = (ph.data ?? []) as Phase[];
  const steps = (st.data ?? []) as Step[];
  const rawAssets = (as.data ?? []) as Omit<Asset, "previewUrl">[];
  // Small signed links for image previews (the ~640 px copy when there is one).
  const previewPaths = rawAssets.filter((a) => String(a.mime_type ?? "").startsWith("image/")).map((a) => a.display_path ?? a.storage_path);
  const signed = previewPaths.length ? await supabase.storage.from("project-files").createSignedUrls(previewPaths, 3600) : { data: [] };
  const urlByPath = new Map((signed.data ?? []).map((u) => [u.path ?? "", u.signedUrl]));
  const assets: Asset[] = rawAssets.map((a) => ({ ...a, previewUrl: urlByPath.get(a.display_path ?? a.storage_path) ?? null }));
  const heroUrl = assets.find((a) => a.id === project.thumbnail_asset_id)?.previewUrl ?? null;

  // Electronics project details, if this project has them. Tolerant like the reads above: before migration 0007 the table is absent.
  const el = await supabase.from("electronics_projects").select("code").eq("project_id", id).maybeSingle();
  const elecCode = el.error ? null : ((el.data?.code as string | undefined) ?? null);
  // Modules (migration 0010). Tolerant: before it the table is missing and the page simply shows no module link.
  const mcount = await supabase.from("project_modules").select("id", { count: "exact", head: true }).eq("project_id", id);
  const moduleCount = mcount.error ? 0 : (mcount.count ?? 0);
  const types = [...new Set(assemblies.map((a) => a.fabrication_type as FabricationType))];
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
