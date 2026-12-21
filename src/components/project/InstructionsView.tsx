import Link from "next/link";
import { notFound } from "next/navigation";
import PrintButton from "@/components/project/PrintButton";
import { fmtIn, fmtMm } from "@/lib/dimensions";
import { findDuplicates } from "@/lib/hardware/unified";
import { requiredQty } from "@/lib/modules/budget";
import { loadUnifiedHardware } from "@/lib/server/hardware-data";
import { loadCutSheet, loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";
import type { V2Build } from "@/lib/v2/types";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const qty = (v: number | string | null) => (v === null || v === "" ? "" : String(parseFloat(Number(v).toFixed(3))));

// One implementation for Classic's instructions page and the 2.0 Build print action.
// A shop-friendly page: phases with numbered steps, then the hardware, cut list and print list. Use the browser's Print
// command, or Save as PDF from the print dialog.
export default async function InstructionsView({ id, backHref, backLabel, build }: { id: string; backHref: string; backLabel: string; build?: V2Build }) {
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();

  const [hw, ph, st, pp, cut] = await Promise.all([
    loadUnifiedHardware(supabase, id),
    supabase.from("build_phases").select("id,name,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("build_steps").select("id,phase_id,title,instructions,completed_at,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("print_parts").select("id,name,quantity,material,infill,supports,orientation,notes,completed_at").eq("project_id", id).order("sort_order").order("created_at"),
    loadCutSheet(supabase, id),
  ]);
  const err = (hw.error ? { message: hw.error } : null) ?? ph.error ?? st.error ?? pp.error ?? (cut.ok ? null : { message: cut.error });
  if (err) return <div className="error" role="alert">Could not load the instructions: {err.message}</div>;

  const phases = ph.data ?? [];
  const steps = st.data ?? [];
  let n = 0;
  const blocks = [
    ...phases.map((p) => ({ id: p.id as string, name: p.name as string, steps: steps.filter((s) => s.phase_id === p.id) })),
    { id: "none", name: "Other steps", steps: steps.filter((s) => !s.phase_id || !phases.some((p) => p.id === s.phase_id)) },
  ].filter((b) => b.steps.length);
  const cutRows = cut.ok ? cut.rows : [];
  // One hardware list: project lines plus Smart Workbench parts; a line that strongly matches a part is printed once (as the part).
  const dups = findDuplicates(hw.items.map((h) => ({ id: h.id, name: h.name, required: h.quantity_required === null ? null : Number(h.quantity_required), acquired: null, unitPrice: null, productUrl: h.product_url, componentId: h.component_id ?? null })), hw.parts.map((p) => ({ id: p.id, sharing: p.sharing, unitPrice: p.unitPrice, owned: p.qtyOwned, allocations: p.allocations, archived: p.archived, hold: p.hold, packSize: p.packSize, name: p.name, productUrl: p.productUrl, inventoryComponentId: p.inventoryComponentId ?? null })));
  const hardware = [
    ...hw.items.filter((h) => !dups.get(h.id)?.strong).map((h) => ({ id: h.id, name: h.name, quantity_required: h.quantity_required as number | null, notes: h.notes, is_ready: h.is_ready })),
    ...hw.parts.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, quantity_required: requiredQty({ sharing: p.sharing, allocations: p.allocations }), notes: p.notes, is_ready: ["received", "installed", "tested"].includes(p.status) })),
  ];
  const prints = pp.data ?? [];

  return (
    <div className="stack sheet">
      <div className="row between no-print">
        <Link href={backHref}>{backLabel}</Link>
        <PrintButton />
      </div>
      <header>
        <p className="label">Build instructions</p>
        <h1>{project.name}</h1>
        {project.description ? <p>{project.description}</p> : null}
        <p className="hint">Sizes in millimetres, with inches beside them where entered. Tick boxes show what is done in BuildLab.</p>
      </header>

      {hardware.length ? (
        <section aria-label="Hardware and fasteners" className="sheet-group">
          <h2>Hardware and fasteners</h2>
          <ul className="sheet-steps">
            {hardware.map((h) => (
              <li key={h.id as string}>
                <span aria-label={h.is_ready ? "Ready" : "Not ready"}>{h.is_ready ? "☑" : "☐"}</span> <b>{qty(h.quantity_required as number | null) ? `${qty(h.quantity_required as number | null)} × ` : ""}{h.name as string}</b>
                {h.notes ? <span className="hint"> — {h.notes as string}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {cutRows.length ? (
        <section aria-label="Cut list" className="sheet-group">
          <h2>Cut list</h2>
          <div className="table-wrap">
            <table className="sheet-table">
              <thead><tr><th scope="col">Part</th><th scope="col">Material</th><th scope="col" className="num">Qty</th><th scope="col">Size (mm)</th><th scope="col">Size (in)</th></tr></thead>
              <tbody>
                {cutRows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{r.name}{r.group ? <div className="hint">{r.group}</div> : null}</th>
                    <td>{r.material ?? ""}</td>
                    <td className="num">{r.quantity}</td>
                    <td className="num">{r.dims.length ? r.dims.map((d) => `${cap(d.label)} ${fmtMm(d.mm)}`).join(" · ") : "—"}</td>
                    <td className="num">{r.dims.some((d) => d.inch !== null && d.inch !== "") ? r.dims.map((d) => `${cap(d.label)} ${fmtIn(d.inch)}`).join(" · ") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {prints.length ? (
        <section aria-label="Print list" className="sheet-group">
          <h2>3D print list</h2>
          <div className="table-wrap">
            <table className="sheet-table">
              <thead><tr><th scope="col">Part</th><th scope="col" className="num">Qty</th><th scope="col">Material</th><th scope="col">Infill</th><th scope="col">Supports</th><th scope="col">Orientation</th></tr></thead>
              <tbody>
                {prints.map((p) => (
                  <tr key={p.id as string}>
                    <th scope="row">{p.name as string}{p.notes ? <div className="hint">{p.notes as string}</div> : null}</th>
                    <td className="num">{(p.quantity as number | null) ?? ""}</td>
                    <td>{(p.material as string | null) ?? ""}</td>
                    <td>{(p.infill as string | null) ?? ""}</td>
                    <td>{(p.supports as string | null) ?? ""}</td>
                    <td>{(p.orientation as string | null) ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {build ? <V2Steps build={build} /> : blocks.length === 0 ? (
        <section className="sheet-group"><h2>Steps</h2><p>No build steps yet. Use Create Draft Build Steps in the workbench, or add steps on the project page.</p></section>
      ) : blocks.map((b) => (
        <section key={b.id} aria-label={b.name} className="sheet-group sheet-phase">
          <h2>{b.name}</h2>
          <ol className="sheet-steps">
            {b.steps.map((s) => {
              n += 1;
              return (
                <li key={s.id as string} className="sheet-step">
                  <span className="n">{n}.</span>
                  <div>
                    <b><span aria-label={s.completed_at ? "Done" : "Not done"}>{s.completed_at ? "☑" : "☐"}</span> {s.title as string}</b>
                    {s.instructions ? <p>{s.instructions as string}</p> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

// The 2.0 Build steps as they are authored there: groups in order, each step with its actions, warnings, notes and checks.
function V2Steps({ build }: { build: V2Build }) {
  const live = build.steps.filter((s) => !s.archived);
  const isDone = (id: string) => ["done", "skipped"].includes(build.results[id]?.status ?? "");
  const sections = [
    ...(live.some((s) => !s.groupId || !build.groups.some((g) => g.id === s.groupId)) ? [{ id: "none", name: build.groups.length ? "Other steps" : "Steps", criteria: null as string | null, dependsOn: [] as string[], steps: live.filter((s) => !s.groupId || !build.groups.some((g) => g.id === s.groupId)) }] : []),
    ...build.groups.map((g) => ({ id: g.id, name: g.name, criteria: g.criteria, dependsOn: g.dependsOn, steps: live.filter((s) => s.groupId === g.id) })),
  ].filter((g) => g.steps.length);
  let n = 0;
  if (sections.length === 0) return <section className="sheet-group"><h2>Steps</h2><p>No build steps yet.</p></section>;
  return (
    <>
      {sections.map((g) => (
        <section key={g.id} aria-label={g.name} className="sheet-group sheet-phase">
          <h2>{g.name}</h2>
          {g.dependsOn.length ? <p className="hint">Waits on: {g.dependsOn.map((d) => build.groups.find((x) => x.id === d)?.name ?? "a removed phase").join(", ")}</p> : null}
          {g.criteria ? <p className="hint">Finished when: {g.criteria}</p> : null}
          <ol className="sheet-steps">
            {g.steps.map((s) => {
              n += 1;
              const mod = s.moduleId ? build.modules.find((m) => m.id === s.moduleId) : null;
              let a = 0;
              return (
                <li key={s.id} className="sheet-step">
                  <span className="n">{n}.</span>
                  <div>
                    <b><span aria-label={isDone(s.id) ? "Done" : "Not done"}>{isDone(s.id) ? "☑" : "☐"}</span> {s.title}{s.optional ? " (optional)" : ""}{mod ? <span className="hint"> · {mod.name}</span> : null}</b>
                    {s.instructions ? <p>{s.instructions}</p> : null}
                    {s.blocks.filter((b) => ["action", "warning", "text", "note"].includes(b.type) && b.text).map((b) => (
                      <p key={b.id}>{b.type === "action" ? `${++a}. ` : b.type === "warning" ? "Warning: " : ""}{b.text}</p>
                    ))}
                    {s.checks.length ? <ul>{s.checks.map((c) => <li key={c.id}>☐ {c.text}{c.unit ? ` (${c.min ?? ""}${c.min != null || c.max != null ? " to " : ""}${c.max ?? ""} ${c.unit})` : ""}</li>)}</ul> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </>
  );
}
