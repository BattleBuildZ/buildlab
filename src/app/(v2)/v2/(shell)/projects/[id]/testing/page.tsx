import { notFound } from "next/navigation";
import CriteriaList from "@/components/elec/CriteriaList";
import ExperimentCard from "@/components/elec/ExperimentCard";
import NewExperiment from "@/components/elec/NewExperiment";
import ItemsPanel from "@/components/modules/ItemsPanel";
import MeasurePanel from "@/components/modules/MeasurePanel";
import BenchView from "@/components/testing/views/BenchView";
import { progress } from "@/lib/elec-project";
import { LIFT_MODULES } from "@/lib/modules/smart-workbench";
import { loadCriteria, loadElecDetails, loadElecLookups } from "@/lib/server/elec-data";
import { loadModuleChecks } from "@/lib/server/modules-data";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";
import { v2TestLinks } from "@/lib/testing-links";

export const metadata = { title: "Testing" };

// Testing owns this project's experiments and completion criteria (electronics projects) and the test procedures and their runs:
// the same Experiments, Criteria and Test Bench components, with the same rules, as classic BuildLab.
export default async function Testing({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  const supabase = await createClient();
  const det = await loadElecDetails(supabase, id);
  const isElec = det.error === null && det.details !== null;
  const [look, cr] = isElec ? await Promise.all([loadElecLookups(supabase, id), loadCriteria(supabase, id)]) : [null, null];
  const loadError = look && look.error !== null ? look.error : cr && cr.error !== null ? cr.error : null;
  const experiments = look && look.error === null ? look.experiments : [];
  const criteria = cr && cr.error === null ? cr.criteria : [];
  const p = progress(experiments, criteria);
  const mc = await loadModuleChecks(supabase, id);
  const modules = mc.ok ? mc.data.filter((m) => m.tests.length + m.problems.length + m.measures.length > 0) : [];
  return (
    <div className="stack">
      {isElec && (
        <>
          {loadError ? <div className="error" role="alert">Could not load the experiments: {loadError}</div> : (
            <>
              <section className="stack" aria-labelledby="h-exp">
                <div><h2 id="h-exp">Experiments</h2><p className="hint">{p.passed} of {p.experiments} experiments passed.</p></div>
                {experiments.length === 0 ? <p className="empty-inline">No experiments yet. Add the first one below.</p> : experiments.map((e) => <ExperimentCard key={e.id} projectId={id} exp={e} />)}
                <NewExperiment projectId={id} />
              </section>
              <section className="stack" aria-labelledby="h-crit">
                <div><h2 id="h-crit">Completion criteria</h2><p className="hint">{p.met} of {p.criteria} met.</p></div>
                <CriteriaList projectId={id} items={criteria} />
              </section>
            </>
          )}
        </>
      )}
      {modules.length > 0 && (
        <section className="stack" aria-labelledby="h-mod">
          <div><h2 id="h-mod">Module checks</h2><p className="hint">Checks, troubleshooting and measurements recorded for each module. Record results here; each result is kept with the module it belongs to.</p></div>
          {modules.map((m) => {
            const passed = m.tests.filter((t) => (t.result ?? (t.done ? "pass" : "pending")) === "pass").length;
            return (
              <details key={m.module.id} className="card section">
                <summary><b>{m.module.name}</b> <span className="hint">{m.tests.length ? `${passed} of ${m.tests.length} checks passed` : "no checks yet"}{m.measures.length ? ` · ${m.measures.length} measurement${m.measures.length === 1 ? "" : "s"}` : ""}</span></summary>
                <div className="stack">
                  <ItemsPanel projectId={id} moduleId={m.module.id} kind="test" items={m.tests} />
                  {m.problems.length > 0 && <><h3>Troubleshooting</h3><ItemsPanel projectId={id} moduleId={m.module.id} kind="troubleshooting" items={m.problems} /></>}
                  {m.measures.length > 0 && <><h3>Measurements</h3><MeasurePanel projectId={id} moduleId={m.module.id} measures={m.measures} lift={(LIFT_MODULES as readonly string[]).includes(m.module.key)} /></>}
                </div>
              </details>
            );
          })}
        </section>
      )}
      <BenchView showArchived={sp.archived === "1"} links={v2TestLinks(id)} />
    </div>
  );
}
