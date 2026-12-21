import Link from "next/link";
import { notFound } from "next/navigation";
import { NewModuleButton } from "@/components/modules/ModuleActions";
import ModulesNav, { SetupNotice } from "@/components/modules/Nav";
import { Meter } from "@/components/project/ui";
import { budget, money, partLine } from "@/lib/modules/budget";
import { MODULE_STATUS_BADGE, MODULE_STATUS_LABEL } from "@/lib/modules/types";
import { isMissing } from "@/lib/server/modules-common";
import { loadModules, loadParts } from "@/lib/server/modules-data";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Modules" };

export default async function ModulesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const mods = await loadModules(supabase, id);
  const head = (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / <Link href={`/projects/${id}`}>{project.name}</Link> / Modules</div>
      <div className="page-head"><div><h1>{project.name}: modules</h1><p className="lede">Each module has its own hardware, steps, wiring, firmware, measurements and checks. Open one to work on it.</p></div><div className="row no-print">{mods.ok ? <NewModuleButton projectId={id} /> : null}</div></div>
    </>
  );
  if (!mods.ok) return <>{head}<SetupNotice message={mods.error} /></>;

  const [parts, items, steps, meas, reviews, prints, fw] = await Promise.all([
    loadParts(supabase, id),
    supabase.from("module_items").select("module_id,kind,done_at").eq("project_id", id).eq("kind", "test"),
    supabase.from("build_steps").select("module_id,completed_at").eq("project_id", id).not("module_id", "is", null),
    supabase.from("module_measurements").select("module_id,status").eq("project_id", id),
    supabase.from("review_items").select("module_id,resolved_at").eq("project_id", id),
    supabase.from("print_parts").select("module_id,completed_at").eq("project_id", id).not("module_id", "is", null),
    supabase.from("firmware_configs").select("module_id").eq("project_id", id),
  ]);
  const broke = [items, steps, meas, reviews, prints, fw].find((r) => r.error && !isMissing(r.error));
  if (broke?.error) return <>{head}<div className="error" role="alert">Could not load the modules: {broke.error.message}</div></>;
  const rows = (r: { data: unknown } | null) => ((r?.data ?? []) as Record<string, unknown>[]);
  const partsData = parts.ok ? parts.data.filter((p) => !p.archived) : [];   // superseded parts stay in the project but count nowhere
  const calcOf = (p: (typeof partsData)[number]) => ({ id: p.id, sharing: p.sharing, unitPrice: p.unitPrice, owned: p.qtyOwned, allocations: p.allocations, hold: p.hold });
  const bud = budget(partsData.map(calcOf));
  const setAside = mods.data.filter((m) => m.inactive);
  const openReview = rows(reviews).filter((r) => !r.resolved_at).length;

  const stat = mods.data.filter((m) => !m.inactive).map((m) => {
    const t = rows(items).filter((x) => x.module_id === m.id), s = rows(steps).filter((x) => x.module_id === m.id), pr = rows(prints).filter((x) => x.module_id === m.id);
    const mine = partsData.filter((p) => p.allocations.some((a) => a.moduleId === m.id));
    const total = t.length + s.length, done = t.filter((x) => x.done_at).length + s.filter((x) => x.completed_at).length;
    return {
      m, total, done, steps: s.length, stepsDone: s.filter((x) => x.completed_at).length, checks: t.length, checksDone: t.filter((x) => x.done_at).length,
      parts: mine.length, toBuy: mine.filter((p) => partLine(calcOf(p)).toBuy > 0).length,
      toMeasure: rows(meas).filter((x) => x.module_id === m.id && x.status === "to_measure").length, review: rows(reviews).filter((x) => x.module_id === m.id && !x.resolved_at).length,
      printed: pr.length, printedDone: pr.filter((x) => x.completed_at).length, firmware: rows(fw).filter((x) => x.module_id === m.id).length,
    };
  });
  const totalAll = stat.reduce((n, s) => n + s.total, 0), doneAll = stat.reduce((n, s) => n + s.done, 0);

  return (
    <>
      {head}
      <ModulesNav projectId={id} current="modules" openReview={openReview} />
      {mods.data.length === 0 ? (
        <div className="empty"><h2>No modules yet</h2><p>Split a bigger project into modules that each have their own hardware, steps, wiring, firmware and checks. Add the first one.</p></div>
      ) : (
        <div className="stack">
          <section className="card section" aria-label="Whole project">
            <div className="sum-grid">
              <div className="sum-tile"><span className="label">Checks and steps done</span><strong>{doneAll} of {totalAll}</strong></div>
              <div className="sum-tile"><span className="label">Components</span><strong>{partsData.length}</strong></div>
              <div className="sum-tile"><span className="label">Still to buy</span><strong>{money(bud.cashNeeded)}</strong>{bud.unpriced ? <span className="hint">{bud.unpriced} parts have no price</span> : null}</div>
              <Link className="sum-tile" href={`/projects/${id}/review`}><span className="label">Open review items</span><strong>{openReview}</strong></Link>
            </div>
            <Meter done={doneAll} total={totalAll} label="Whole project progress" />
          </section>
          <div className="proc-grid">
            {stat.map((s) => (
              <article key={s.m.id} className="card section proc-card" aria-labelledby={`m-${s.m.id}`}>
                <h2 id={`m-${s.m.id}`} style={{ fontSize: 18 }}><Link href={`/projects/${id}/modules/${s.m.key}`}>{s.m.name}</Link></h2>
                <span className={`badge ${MODULE_STATUS_BADGE[s.m.status]}`}>{MODULE_STATUS_LABEL[s.m.status]}</span>
                {s.m.purpose ? <p className="hint">{s.m.purpose}</p> : null}
                <Meter done={s.done} total={s.total} label={`${s.m.name} progress`} />
                <p className="hint">{s.stepsDone} of {s.steps} steps · {s.checksDone} of {s.checks} checks · {s.printedDone} of {s.printed} printed</p>
                <p className="hint">{s.parts} components ({s.toBuy} to buy) · {s.toMeasure} to measure · {s.review} open review · {s.firmware} firmware file{s.firmware === 1 ? "" : "s"}</p>
              </article>
            ))}
          </div>
          {setAside.length ? (
            <section className="card section" aria-labelledby="h-aside">
              <h2 id="h-aside">Set aside</h2>
              <p className="hint">Inactive routes are kept, not deleted, and are left out of progress and estimates: {setAside.map((m, i) => <span key={m.id}>{i ? ", " : ""}<Link href={`/projects/${id}/modules/${m.key}`}>{m.name}</Link></span>)}.</p>
            </section>
          ) : null}
          <section className="card section" aria-labelledby="h-live">
            <h2 id="h-live">Planned: live workshop dashboard</h2>
            <p className="hint">Not built. Planned to show workstation heights, vacuum running status, the selected dust route, controller connectivity, sensor readings, maintenance alerts and fault history.</p>
            <p><b>Keep physical movement locally controlled, with independent hardware safety interlocks. The workbench must remain functional without internet, Supabase or BuildLab connectivity.</b></p>
            <p className="hint">So the dashboard will only ever read what the controller reports. It will not move anything, and nothing on the bench will wait for it.</p>
          </section>
        </div>
      )}
    </>
  );
}
