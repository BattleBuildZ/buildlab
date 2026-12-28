// Turns what BuildLab knows about a project into the text the assistant is given.
// Pure: no database, no network. The manifest says exactly what was and was not included, and is shown to the person.
import type { StepResult, BuildStep } from "@/lib/build/types";

export type ContextData = {
  project: { id: string; name: string; description: string | null; status: string; features: string[] };
  steps: BuildStep[];                       // active steps in order
  selectedStepId: string | null;
  results: Record<string, StepResult>;
  resourceTitles: { id: string; kind: string; title: string }[];
  codeExcerpts: { title: string; text: string; revision: number }[];
  hardware: { name: string; required: number | null; acquired: number | null; ready: boolean; notes: string | null; unitPrice: number | null; url: string | null }[];
  cut: { name: string; material: string | null; quantity: number; note: string | null; dims: { label: string; mm: number | null; inch: number | null }[] }[];
  inventory: { name: string; partNumber: string | null; onHand: number | null; logicVoltage: number | null }[];
  gpio: { signal: string | null; gpio: number; fn: string | null; terminal: string | null; status: string | null; logicVoltage: number | null }[];
  documents: string[];
  memory?: { kind: string; title: string; detail: string | null; mm: number | null }[];   // what the person has already settled
};
export type ManifestItem = { section: string; included: number; total: number; note?: string };
export type BuiltContext = { text: string; manifest: ManifestItem[]; chars: number; truncated: boolean };

export const CONTEXT_BUDGET = 24_000;
const MM = 25.4;
const r1 = (n: number) => String(Math.round(n * 10) / 10);
const r3 = (n: number) => String(Math.round(n * 1000) / 1000);
// Both units are always shown. When only one is stored the other is calculated (exact 25.4 mm per inch), for display only.
export function both(mm: number | null, inch: number | null): string {
  if (mm == null && inch == null) return "(no size)";
  if (mm != null && inch != null) return `${r1(mm)} mm (${r3(inch)} in)`;
  if (mm != null) return `${r1(mm)} mm (${r3(mm / MM)} in)`;
  return `${r1((inch as number) * MM)} mm (${r3(inch as number)} in)`;
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const oneLine = (s: string | null | undefined, n: number) => clip((s ?? "").replace(/\s+/g, " ").trim(), n);

type Section = { name: string; total: number; lines: string[]; cap: number; header: string };

function stepLine(s: BuildStep, i: number, r: StepResult | undefined): string {
  const st = r ? (r.source === "v2" && r.stepRevision < s.revision && r.status === "done" ? "done, review needed" : r.status) : "not started";
  return `${i + 1}. ${s.title} [${st}${s.optional ? ", optional" : ""}] id=${s.id}`;
}

export function stepDetail(s: BuildStep, r: StepResult | undefined): string {
  const out: string[] = [`STEP: ${s.title}`, `id=${s.id} revision=${s.revision}${s.optional ? " optional" : ""}${s.estMinutes ? ` about ${s.estMinutes} min` : ""}`];
  if (r) out.push(`progress: ${r.status}${Object.keys(r.checks).length ? `, ${Object.values(r.checks).filter(Boolean).length} of ${s.checks.filter((c) => c.kind === "check").length} checks ticked` : ""}`);
  if (s.instructions) out.push(`instructions: ${oneLine(s.instructions, 1500)}`);
  s.blocks.forEach((b) => out.push(`- ${b.type}: ${oneLine(b.text, 700)}${b.resourceId ? " (linked resource)" : ""}`));
  s.checks.forEach((c) => out.push(`- ${c.kind === "reading" ? "reading" : c.kind === "count" ? "counter" : "check"}${c.required ? " (required)" : ""}: ${oneLine(c.text, 300)}${c.kind === "reading" ? ` [${c.min ?? "?"} to ${c.max ?? "?"} ${c.unit ?? ""}]` : c.kind === "count" ? ` [target ${c.min ?? "?"}]` : ""}${r ? (c.kind === "check" ? (r.checks[c.id] ? " - ticked" : " - not ticked") : r.readings[c.id]?.value ? (c.kind === "count" ? ` - counted ${r.readings[c.id].value}` : ` - entered ${r.readings[c.id].value}`) : (c.kind === "count" ? " - counted 0" : " - no reading")) : ""}`));
  if (s.notes) out.push(`notes: ${oneLine(s.notes, 600)}`);
  return out.join("\n");
}

export function buildContext(d: ContextData, budget = CONTEXT_BUDGET): BuiltContext {
  const sel = d.steps.find((s) => s.id === d.selectedStepId) ?? null;
  const done = d.steps.filter((s) => d.results[s.id]?.status === "done").length;
  const head = [`PROJECT: ${d.project.name}`, `status: ${d.project.status}`, d.project.description ? `about: ${oneLine(d.project.description, 600)}` : "", `workspaces shown: ${d.project.features.join(", ") || "none"}`, `progress: ${done} of ${d.steps.length} steps done`].filter(Boolean).join("\n");
  const selected = sel ? stepDetail(sel, d.results[sel.id]) : "";

  const memory = d.memory ?? [];
  const sections: Section[] = [
    { name: "Project memory", total: memory.length, header: "PROJECT MEMORY (what the person has already settled; these are their decisions, sizes and requirements)", cap: 4000, lines: memory.map((m) => `- ${m.kind}: ${oneLine(m.title, 200)}${m.kind === "measurement" ? ` = ${both(m.mm, null)}` : ""}${m.detail ? `. ${oneLine(m.detail, 300)}` : ""}`) },
    { name: "Steps", total: d.steps.length, header: "STEPS IN ORDER", cap: 5000, lines: d.steps.map((s, i) => stepLine(s, i, d.results[s.id])) },
    { name: "Resources", total: d.resourceTitles.length, header: "LINKED RESOURCES", cap: 1500, lines: d.resourceTitles.map((r) => `- ${r.kind}: ${r.title}`) },
    { name: "Parts and hardware", total: d.hardware.length, header: "PARTS LIST", cap: 3500, lines: d.hardware.map((h) => `- ${h.name}: need ${h.required ?? "?"}, have ${h.acquired ?? 0}${h.ready ? ", ready" : ""}${h.unitPrice != null ? `, price each ${h.unitPrice}` : ""}${h.notes ? `. ${oneLine(h.notes, 160)}` : ""}${h.url ? ` (${clip(h.url, 80)})` : ""}`) },
    { name: "Cut list", total: d.cut.length, header: "CUT LIST (mm and in)", cap: 4500, lines: d.cut.map((c) => `- ${c.name} x${c.quantity}${c.material ? `, ${c.material}` : ""}: ${c.dims.map((x) => `${x.label || "size"} ${both(x.mm, x.inch)}`).join("; ") || "no sizes"}${c.note ? `. ${oneLine(c.note, 140)}` : ""}`) },
    { name: "GPIO assignments", total: d.gpio.length, header: "GPIO ASSIGNMENTS", cap: 3500, lines: d.gpio.map((g) => `- GPIO${g.gpio}: ${g.signal ?? "(unnamed)"}${g.fn ? `, ${g.fn}` : ""}${g.terminal ? `, terminal ${g.terminal}` : ""}${g.logicVoltage != null ? `, ${g.logicVoltage} V logic` : ""}${g.status ? `, ${g.status}` : ""}`) },
    { name: "Code", total: d.codeExcerpts.length, header: "CODE (current versions, may be shortened)", cap: 10000, lines: d.codeExcerpts.map((c) => `--- ${c.title} (version ${c.revision})\n${c.text}`) },
    { name: "Electronics inventory", total: d.inventory.length, header: "ELECTRONICS IN STOCK (whole workshop, not only this project)", cap: 2500, lines: d.inventory.map((c) => `- ${c.name}${c.partNumber ? ` (${c.partNumber})` : ""}: ${c.onHand ?? 0} on hand${c.logicVoltage != null ? `, ${c.logicVoltage} V logic` : ""}`) },
    { name: "Reference documents", total: d.documents.length, header: "REFERENCE DOCUMENTS (titles only, contents not shared)", cap: 1000, lines: d.documents.map((t) => `- ${t}`) },
  ];

  const parts: string[] = [head];
  const manifest: ManifestItem[] = [{ section: "Project", included: 1, total: 1 }];
  let used = head.length;
  let truncated = false;
  if (sel) {
    const t = clip(selected, 4500);
    parts.push("SELECTED STEP\n" + t); used += t.length + 16;
    manifest.push({ section: "Selected step", included: 1, total: 1, note: t.length < selected.length ? "shortened" : undefined });
  } else manifest.push({ section: "Selected step", included: 0, total: 0, note: "no step selected" });

  for (const s of sections) {
    const room = Math.max(0, Math.min(s.cap, budget - used - 40));
    const kept: string[] = []; let len = s.header.length + 1;
    for (const line of s.lines) {
      const cost = line.length + 1;
      if (len + cost > room) break;
      kept.push(line); len += cost;
    }
    // A single oversized item (such as a long sketch) is shortened rather than dropped, so the assistant sees at least its start.
    if (!kept.length && s.lines.length && room > 400) { kept.push(clip(s.lines[0], room - s.header.length - 20)); len = s.header.length + 1 + kept[0].length; }
    manifest.push({ section: s.name, included: kept.length, total: s.total, note: kept.length < s.total ? (kept.length ? "list shortened to fit" : "left out to fit") : undefined });
    if (kept.length < s.total) truncated = true;
    if (kept.length) { parts.push(`${s.header}\n${kept.join("\n")}`); used += len + 1; }
  }
  if (sel && manifest.find((m) => m.section === "Selected step")?.note) truncated = true;
  const text = parts.join("\n\n");
  return { text, manifest, chars: text.length, truncated };
}
