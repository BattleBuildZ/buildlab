import Link from "next/link";
import DeleteProjectButton from "@/components/DeleteProjectButton";
import DetailsForm from "@/components/elec/DetailsForm";
import AiProjectToggle from "@/components/buildlab/AiProjectToggle";
import FeatureToggles from "@/components/buildlab/FeatureToggles";
import { aiFlag } from "@/lib/ai/providers";
import { DEV_STATUS_LABEL, type DevStatus, type Difficulty, type Firmware, type Platform } from "@/lib/elec-project";
import { loadStatus } from "@/lib/server/ai-data";
import { loadElecDetails } from "@/lib/server/elec-data";
import GroupGrid from "@/components/buildlab/GroupGrid";
import ProjectBoards from "@/components/buildlab/ProjectBoards";
import { loadBoards } from "@/lib/server/boards-data";
import { Icon } from "@/components/buildlab/icons";
import { groupTiles, selectedGroup } from "@/lib/build/groups";
import { stepPercent } from "@/lib/build/progress";
import { FEATURE_LABEL, PRESET_LABEL } from "@/lib/build/features";
import { UUID, isSetup, loadBuild, progressOf, resumeStep } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";

export const metadata = { title: "Overview" };

export default async function Overview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ group?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const b = await loadBuild(await createClient(), id);
  if (!b || isSetup(b)) return null;
  const { total, done, pct } = progressOf(b);
  const next = resumeStep(b);
  const finished = total > 0 && !next;
  const issues = Object.values(b.notes).reduce((n, x) => n + x.issues, 0);
  const det = await loadElecDetails(await createClient(), id);
  const d = det.error === null ? det.details : null;
  const ai = aiFlag() ? await loadStatus(await createClient(), id).catch(() => null) : null;
  const review = b.steps.filter((s) => { const r = b.results[s.id]; return r && r.status === "done" && r.source === "v2" && r.stepRevision < s.revision; }).length;
  const { count: fileCount } = await (await createClient()).from("project_assets").select("id", { count: "exact", head: true }).eq("project_id", id).neq("kind", "thumbnail");
  const wsNames = b.project.presets.length ? b.project.presets.map((p) => PRESET_LABEL[p]) : b.project.features.map((f) => FEATURE_LABEL[f]);
  const boardsHere = await loadBoards(await createClient(), id);
  const boardsAll = boardsHere.missing ? null : await loadBoards(await createClient());
  const tiles = groupTiles(b);
  const sel = selectedGroup(tiles, sp.group, null, next?.id);
  const nextGroup = next ? tiles.find((t) => t.steps.some((x) => x.id === next.id)) : null;
  const nextPos = next && nextGroup ? nextGroup.steps.findIndex((x) => x.id === next.id) + 1 : 0;
  return (
    <div className="stack">
      {b.project.description && <p className="hint" style={{ margin: 0 }}>{b.project.description}</p>}
      <section className="bl-banner" aria-label="Next step">
        <div>
          {total === 0
            ? <><p className="lab">Get started</p><h2>No steps yet</h2><p>Add the first step of the build.</p></>
            : finished
              ? <><p className="lab">All done</p><h2>All steps are done</h2><p>{done} of {total} steps done{issues ? ` · ${issues} issue${issues === 1 ? "" : "s"} reported` : ""}{review ? ` · ${review} step${review === 1 ? "" : "s"} changed since completed (review needed)` : ""}</p></>
              : <><p className="lab">Up next{nextGroup && nextGroup.id !== "none" ? ` · ${nextGroup.name}` : ""}</p><h2>{next!.title}</h2><p>Step {nextPos} of {nextGroup?.total ?? total} in this group · {done} of {total} steps done{issues ? ` · ${issues} issue${issues === 1 ? "" : "s"} reported` : ""}{review ? ` · ${review} step${review === 1 ? "" : "s"} changed since completed (review needed)` : ""}</p></>}
        </div>
        {total === 0
          ? <Link className="btn btn-primary bl-cta" href={`/projects/${id}/build?new=1`}>Add first step</Link>
          : b.project.status === "planning"
            ? <Link className="btn bl-cta" href={`/projects/${id}/build`}>Plan the steps (Planning)</Link>
          : finished
            ? <Link className="btn bl-cta" href={`/projects/${id}/build`}>All steps done. Review the build</Link>
            : <Link className="btn btn-primary bl-cta" href={`/projects/${id}/workshop`}><Icon name="play" size={18} />Resume “{next!.title}” in Workshop Mode</Link>}
      </section>
      <section className="bl-stats" aria-label="Project stats">
        <div className="bl-stat"><b>{pct}%</b><span>Done</span><small>{done} of {total} step{total === 1 ? "" : "s"} finished</small></div>
        <div className="bl-stat"><b>{tiles.filter((t) => t.id !== "none").length}</b><span>Groups</span><small>{tiles.filter((t) => t.state === "done").length} finished</small></div>
        <Link className="bl-stat" href={`/projects/${id}/files`}><b>{fileCount ?? 0}</b><span>Files attached</span><small>Open the Files tab</small></Link>
        <a className="bl-stat" href="#settings"><b>{wsNames.length}</b><span>Workspaces attached</span><small>{wsNames.length ? wsNames.join(", ") : "Overview, Build and Files only"}</small></a>
        <Link className="bl-stat" href={`/projects/${id}/build/troubleshooting`}><b>{issues}</b><span>Issues reported</span><small>{issues ? "See them in Troubleshooting" : "None so far"}</small></Link>
      </section>
      {(b.project.features.includes("wiring") || b.project.features.includes("code") || b.project.features.includes("testing")) && (
        <nav className="row" aria-label="Project tools">
          {b.project.features.includes("wiring") && <Link className="btn" href={`/projects/${id}/wiring`}><Icon name="chip" size={18} /> Wiring</Link>}
          {b.project.features.includes("code") && <Link className="btn" href={`/projects/${id}/code`}><Icon name="code" size={18} /> Code</Link>}
          {b.project.features.includes("testing") && <Link className="btn" href={`/projects/${id}/build/testing`}><Icon name="flask" size={18} /> Testing</Link>}
        </nav>
      )}
      {!boardsHere.missing && boardsAll && !boardsAll.missing && (
        <ProjectBoards projectId={id} linked={boardsHere.boards} others={boardsAll.boards.filter((x) => !x.archived && !boardsHere.boards.some((l) => l.id === x.id)).map((x) => ({ id: x.id, name: x.name }))} />
      )}
      {tiles.length > 0 && (
        <div className="bl-split">
          <GroupGrid
            tiles={tiles}
            selectedId={sel?.id ?? null}
            hrefFor={(gid) => `/projects/${id}?group=${gid}`}
            add={<Link href={`/projects/${id}/build?addGroup=1`} className="bl-tile bl-tile-add"><span className="bl-badge"><Icon name="plus" /></span><span className="bl-tile-name">Add group</span></Link>}
          />
          {sel && (
            <section className="bl-steps" aria-label={`Steps in ${sel.name}`}>
              <h2>{sel.name}</h2>
              <p className="hint" style={{ margin: "0 0 10px" }}>{sel.done} of {sel.total} step{sel.total === 1 ? "" : "s"} done{sel.state === "blocked" ? " · Waiting on an earlier group" : ""}</p>
              <ul className="bl-outline">
                {sel.steps.map((st) => {
                  const ok = ["done", "skipped"].includes(b.results[st.id]?.status ?? "");
                  return (
                    <li key={st.id} className="bl-item">
                      <span className={`bl-check${ok ? " done" : ""}`} aria-hidden="true">{ok && <Icon name="check" />}</span>
                      <Link className="t bl-tile-link" href={`/projects/${id}/build?step=${st.id}`}>{st.title}<span className="sr-only">{ok ? " (done)" : ""}</span></Link>
                      {!ok && st.checks.length > 0 && <span className="bl-pct" aria-label={`${stepPercent(st, b.results[st.id])} percent done`}>{stepPercent(st, b.results[st.id])}%</span>}
                      {next?.id === st.id && <span className="bl-tag">Up next</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
      <section className="bl-panel ps" id="settings" aria-labelledby="set-h">
        <h2 id="set-h" className="ps-title"><Icon name="sliders" size={30} /> Project settings</h2>
        {d && (
          <div className="stack ps-sec" aria-labelledby="det">
            <h3 id="det">Details</h3>
            <p className="hint">{d.code} · {DEV_STATUS_LABEL[d.dev_status as DevStatus]}</p>
            <DetailsForm projectId={id} initial={{ platform: d.platform as Platform, firmware: d.firmware as Firmware, difficulty: d.difficulty as Difficulty, dev_status: d.dev_status as DevStatus, category: d.category ?? "", microcontroller: d.microcontroller ?? "", power_requirements: d.power_requirements ?? "", objective: d.objective ?? "", enabled_tabs: d.enabled_tabs as never }} />
          </div>
        )}
        <div className="ps-sec" aria-label="Project type and workspaces"><FeatureToggles projectId={id} presets={b.project.presets} features={b.project.features} /></div>
        {ai && ai.state === "ready" && <div className="ps-sec" aria-labelledby="aip"><AiProjectToggle projectId={id} enabled={ai.projectEnabled} /></div>}
        <div className="ps-sec ps-row ps-delete" aria-labelledby="proj">
          <span className="ps-rico ps-tone-red"><Icon name="trash" size={24} /></span>
          <div className="ps-rtext"><h3 id="proj" className="ps-rhead">Delete project</h3><p className="hint">{b.project.status === "in_progress" ? "An active project cannot be deleted. Mark it completed first." : "Deleting removes the project from your lists. You are asked to confirm twice."}</p></div>
          <div>{b.project.status === "in_progress" ? <button type="button" className="btn" disabled aria-describedby="proj">Delete project</button> : <DeleteProjectButton id={id} name={b.project.name} redirectTo="/projects" />}</div>
        </div>
      </section>
    </div>
  );
}
