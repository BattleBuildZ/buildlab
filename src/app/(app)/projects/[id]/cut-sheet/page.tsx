import Link from "next/link";
import { notFound } from "next/navigation";
import PrintButton from "@/components/project/PrintButton";
import { fmtIn, fmtMm } from "@/lib/dimensions";
import { loadCutSheet, loadProjectName, type SheetCutRow } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Cut sheet" };

const COLS = ["length", "width", "thickness", "diameter"] as const;
const dim = (r: SheetCutRow, k: string) => r.dims.find((d) => d.label.trim().toLowerCase() === k);
const other = (r: SheetCutRow) => r.dims.filter((d) => !COLS.includes(d.label.trim().toLowerCase() as (typeof COLS)[number]));
const sortKey = (r: SheetCutRow) => Number(dim(r, "length")?.mm ?? r.dims[0]?.mm ?? -1);

function Table({ rows }: { rows: SheetCutRow[] }) {
  const used = COLS.filter((k) => rows.some((r) => dim(r, k)));
  return (
    <div className="table-wrap">
      <table className="sheet-table">
        <thead>
          <tr>
            <th scope="col">Part</th>
            <th scope="col">Material</th>
            <th scope="col" className="num">Qty</th>
            {used.map((k) => <th key={k} scope="col" className="num">{k[0].toUpperCase() + k.slice(1)} (mm)</th>)}
            {used.map((k) => <th key={`${k}i`} scope="col" className="num">{k[0].toUpperCase() + k.slice(1)} (in)</th>)}
            <th scope="col">Cut</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">
                {r.name}
                {other(r).length ? <div className="hint">{other(r).map((d) => `${d.label}: ${fmtMm(d.mm)} / ${fmtIn(d.inch)}`).join("; ")}</div> : null}
                {r.fabrication_note ? <div className="hint">{r.fabrication_note}</div> : null}
                {r.needs_review ? <div className="error-inline">Needs review{r.review_note ? `: ${r.review_note}` : ""}</div> : null}
              </th>
              <td>{r.material ?? ""}</td>
              <td className="num">{r.quantity}</td>
              {used.map((k) => <td key={k} className="num">{fmtMm(dim(r, k)?.mm)}</td>)}
              {used.map((k) => <td key={`${k}i`} className="num">{fmtIn(dim(r, k)?.inch)}</td>)}
              <td className="num"><span aria-label={`${r.done} of ${r.quantity} cut`}>{"☐ ".repeat(Math.max(0, r.quantity - r.done)).trim()}{r.done ? ` ☑×${r.done}` : ""}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function CutSheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const { id } = await params;
  const { view } = await searchParams;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const sheet = await loadCutSheet(supabase, id);
  if (!sheet.ok) return <div className="error" role="alert">Could not load the cut list: {sheet.error}</div>;

  const bySize = view === "size";
  const groups = bySize
    ? [{ id: "all", name: "All pieces, longest first", rows: [...sheet.rows].sort((a, b) => sortKey(b) - sortKey(a)) }]
    : sheet.assemblies.map((a) => ({ id: a.id, name: a.name, rows: sheet.rows.filter((r) => r.assemblyId === a.id) })).filter((g) => g.rows.length);
  const total = sheet.rows.reduce((n, r) => n + r.quantity, 0);

  return (
    <div className="stack sheet">
      <div className="row between no-print">
        <Link href={`/projects/${id}/workbench`}>← Back to the workbench</Link>
        <div className="row">
          <Link className="btn btn-sm" href={`/projects/${id}/cut-sheet`} aria-current={!bySize}>By group</Link>
          <Link className="btn btn-sm" href={`/projects/${id}/cut-sheet?view=size`} aria-current={bySize}>By size</Link>
          <a className="btn btn-sm" href={`/projects/${id}/cut-list/export`} download>Export CSV</a>
          <PrintButton />
        </div>
      </div>
      <header>
        <p className="label">Cut sheet</p>
        <h1>{project.name}</h1>
        <p className="hint">{sheet.rows.length} cut list row{sheet.rows.length === 1 ? "" : "s"}, {total} piece{total === 1 ? "" : "s"}. Sizes are the cut sizes: length along the grain or longest side. Millimetres and inches are stored separately, so a blank inch column means no inch size was entered.</p>
      </header>
      {groups.length === 0 ? <p>The cut list is empty.</p> : groups.map((g) => (
        <section key={g.id} aria-label={g.name} className="sheet-group">
          <h2>{g.name}</h2>
          <Table rows={g.rows} />
        </section>
      ))}
    </div>
  );
}
