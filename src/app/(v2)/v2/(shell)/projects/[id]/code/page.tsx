import Link from "next/link";
import { notFound } from "next/navigation";
import FirmwarePanel from "@/components/modules/Firmware";
import NewCode from "@/components/v2/NewCode";
import { loadFirmware } from "@/lib/server/modules-data";
import { UUID, isSetup, loadBuild, writeState } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Code" };

export default async function CodePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id);
  if (!b || isSetup(b)) return null;
  // Firmware files from the Smart Workbench (YAML and other configs, every version kept) sit with the code, only when the project has any.
  const fw = await loadFirmware(supabase, id);
  const firmware = fw.ok ? fw.data : [];
  const files = b.resources.filter((r) => !r.archived && (r.kind === "code" || r.kind === "board"));
  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Code</h1><p className="hint">Sketches and firmware, with every saved version kept.</p></div></div>
      {files.length === 0 ? <p className="empty-inline">No code files yet. Add one below, or import a guide that includes a sketch.</p> : (
        <ul className="file-list">
          {files.map((f) => {
            const used = b.steps.filter((s) => s.blocks.some((x) => x.resourceId === f.id)).length;
            return <li key={f.id} className="file-item"><div><Link href={`/v2/projects/${id}/code/${f.id}`}><strong>{f.title}</strong></Link><div className="hint">{f.path ?? "no file name"} · {f.currentRevision === 0 ? "no code yet" : `version ${f.currentRevision}`} · used in {used} step{used === 1 ? "" : "s"}</div></div></li>;
          })}
        </ul>
      )}
      <NewCode projectId={id} canWrite={writeState().allowed} />
      {firmware.length > 0 && (
        <section className="stack" aria-labelledby="h-fw">
          <div><h2 id="h-fw">Firmware files</h2><p className="hint">Saved configs, each save kept as a numbered version.</p></div>
          <FirmwarePanel projectId={id} moduleId={null} configs={firmware} modules={b.modules} downloadBase={`/v2/projects/${id}/code/firmware`} />
        </section>
      )}
    </div>
  );
}
