import type { Metadata } from "next";
import Link from "next/link";
import NewElecProject from "@/components/elec/NewElecProject";
import { DEV_STATUS_LABEL, DIFFICULTY_LABEL, FIRMWARE_LABEL, PLATFORM_LABEL, progress, type DevStatus, type Difficulty, type Firmware, type Platform } from "@/lib/elec-project";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Electronics Projects" };

type Row = { project_id: string; code: string; platform: Platform; firmware: Firmware; difficulty: Difficulty; dev_status: DevStatus; projects: { id: string; name: string; deleted_at: string | null } | null };

export default async function ElectronicsProjectsPage() {
  const supabase = await createClient();
  const res = await supabase.from("electronics_projects").select("project_id,code,platform,firmware,difficulty,dev_status,projects!inner(id,name,deleted_at)").is("projects.deleted_at", null).order("code");
  const notSetUp = Boolean(res.error && (res.error.code === "42P01" || res.error.code === "PGRST205" || /Could not find the table|does not exist/i.test(res.error.message)));
  if (res.error && !notSetUp) return <div className="error" role="alert">Could not load electronics projects: {res.error.message}</div>;
  const rows = (notSetUp ? [] : (res.data ?? [])) as unknown as Row[];

  const ids = rows.map((r) => r.project_id);
  const [ex, cr] = ids.length
    ? await Promise.all([
        supabase.from("project_experiments").select("project_id,status").in("project_id", ids),
        supabase.from("project_criteria").select("project_id,met").in("project_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const exBy = new Map<string, { status: string }[]>(), crBy = new Map<string, { met: boolean }[]>();
  for (const e of ex.data ?? []) exBy.set(e.project_id as string, [...(exBy.get(e.project_id as string) ?? []), { status: e.status as string }]);
  for (const c of cr.data ?? []) crBy.set(c.project_id as string, [...(crBy.get(c.project_id as string) ?? []), { met: c.met as boolean }]);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Electronics</p>
          <h1>Electronics Projects</h1>
          <p className="lede">Each project keeps its experiments, completion criteria and the components it needs. Build steps, files and cut lists stay on the normal project page.</p>
        </div>
        {notSetUp ? null : <NewElecProject />}
      </div>
      {notSetUp ? (
        <div className="notice" role="status">Electronics projects are not set up yet. Run migration 0007 in the Supabase SQL editor, then reload this page.</div>
      ) : rows.length === 0 ? (
        <div className="empty"><h2>No electronics projects yet</h2><p>Start from the ESPHome Vacuum Center template (ELEC-001) or a blank project.</p></div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Code</th><th>Project</th><th>Platform</th><th>Status</th><th>Experiments passed</th><th>Criteria met</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const p = progress(exBy.get(r.project_id) ?? [], crBy.get(r.project_id) ?? []);
                return (
                  <tr key={r.project_id}>
                    <td><b>{r.code}</b></td>
                    <td><Link href={`/electronics/projects/${r.project_id}`}>{r.projects?.name ?? "Untitled"}</Link><div className="hint">{DIFFICULTY_LABEL[r.difficulty]}</div></td>
                    <td>{PLATFORM_LABEL[r.platform]} · {FIRMWARE_LABEL[r.firmware]}</td>
                    <td><span className="badge badge-type">{DEV_STATUS_LABEL[r.dev_status]}</span></td>
                    <td>{p.passed} of {p.experiments}</td>
                    <td>{p.met} of {p.criteria}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
