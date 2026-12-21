import Link from "next/link";
import DeleteProjectButton from "@/components/DeleteProjectButton";
import DetailsForm from "@/components/elec/DetailsForm";
import AiProjectToggle from "@/components/v2/AiProjectToggle";
import FeatureToggles from "@/components/v2/FeatureToggles";
import { aiFlag } from "@/lib/ai/providers";
import { DEV_STATUS_LABEL, type DevStatus, type Difficulty, type Firmware, type Platform } from "@/lib/elec-project";
import { loadStatus } from "@/lib/server/ai-data";
import { loadElecDetails } from "@/lib/server/elec-data";
import { Meter } from "@/components/project/ui";
import { UUID, isSetup, loadBuild, progressOf, resumeStep, writeState } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";

export const metadata = { title: "Overview" };

export default async function Overview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const b = await loadBuild(await createClient(), id);
  if (!b || isSetup(b)) return null;
  const { total, done } = progressOf(b);
  const next = resumeStep(b);
  const finished = total > 0 && !next;
  const issues = Object.values(b.notes).reduce((n, x) => n + x.issues, 0);
  const det = await loadElecDetails(await createClient(), id);
  const d = det.error === null ? det.details : null;
  const ai = aiFlag() ? await loadStatus(await createClient(), id).catch(() => null) : null;
  const review = b.steps.filter((s) => { const r = b.results[s.id]; return r && r.status === "done" && r.source === "v2" && r.stepRevision < s.revision; }).length;
  return (
    <div className="stack">
      <div className="v2-head">
        <div><h1>{b.project.name}</h1>{b.project.description && <p className="hint">{b.project.description}</p>}</div>
        {total === 0
          ? <Link className="btn btn-primary v2-cta" href={`/v2/projects/${id}/build?new=1`}>Add first step</Link>
          : finished
            ? <Link className="btn v2-cta" href={`/v2/projects/${id}/build`}>All steps done. Review the build</Link>
            : <Link className="btn btn-primary v2-cta" href={`/v2/projects/${id}/workshop`}>Resume “{next!.title}”</Link>}
      </div>
      {total > 0 && (
        <section className="card stack" aria-label="Progress">
          <Meter done={done} total={total} label="Build progress" />
          <div className="hint">{done} of {total} steps done{issues ? ` · ${issues} issue${issues === 1 ? "" : "s"} reported` : ""}{review ? ` · ${review} step${review === 1 ? "" : "s"} changed since completed (review needed)` : ""}</div>
        </section>
      )}
      <div className="grid">
        <Link className="card stack" href={`/v2/projects/${id}/build`} style={{ textDecoration: "none", color: "inherit" }}><strong>Build</strong><span className="hint">Edit instructions, import a guide, or use a template.</span></Link>
        <Link className="card stack" href={`/v2/projects/${id}/files`} style={{ textDecoration: "none", color: "inherit" }}><strong>Files</strong><span className="hint">Plans, drawings and photos.</span></Link>
        <Link className="card stack" href={`/projects/${id}`} style={{ textDecoration: "none", color: "inherit" }}><strong>Classic view</strong><span className="hint">Open this project in classic BuildLab.</span></Link>
      </div>
      {d && (
        <section className="card stack" aria-labelledby="det">
          <h2 id="det">Details</h2>
          <p className="hint">{d.code} · {DEV_STATUS_LABEL[d.dev_status as DevStatus]}</p>
          <DetailsForm projectId={id} hideTabs initial={{ platform: d.platform as Platform, firmware: d.firmware as Firmware, difficulty: d.difficulty as Difficulty, dev_status: d.dev_status as DevStatus, category: d.category ?? "", microcontroller: d.microcontroller ?? "", power_requirements: d.power_requirements ?? "", objective: d.objective ?? "", enabled_tabs: d.enabled_tabs as never }} />
        </section>
      )}
      <section className="card stack" aria-labelledby="ws"><h2 id="ws">Workspaces</h2><FeatureToggles projectId={id} presets={b.project.presets} features={b.project.features} canWrite={writeState().allowed} /></section>
      {ai && ai.state === "ready" && <section className="card stack" aria-labelledby="aip"><h2 id="aip">Build Assistant</h2><AiProjectToggle projectId={id} enabled={ai.projectEnabled} canWrite={writeState().allowed} /></section>}
      <section className="card stack" aria-labelledby="proj"><h2 id="proj">Project</h2><p className="hint">Deleting removes the project from your lists. You are asked to confirm twice.</p><div><DeleteProjectButton id={id} name={b.project.name} redirectTo="/v2/projects" /></div></section>
    </div>
  );
}
