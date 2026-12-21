import { notFound } from "next/navigation";
import CriteriaList from "@/components/elec/CriteriaList";
import ExperimentCard from "@/components/elec/ExperimentCard";
import NewExperiment from "@/components/elec/NewExperiment";
import BenchView from "@/components/testing/views/BenchView";
import { progress } from "@/lib/elec-project";
import { loadCriteria, loadElecDetails, loadElecLookups } from "@/lib/server/elec-data";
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
      <BenchView showArchived={sp.archived === "1"} links={v2TestLinks(id)} />
    </div>
  );
}
