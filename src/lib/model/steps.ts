// Draft build steps, built only from what the project actually contains. Nothing is invented: anything the project does
// not say (fastener type, finish, material, infill) is left as a blank for you to fill in.
import { fmtIn, fmtMm } from "@/lib/dimensions";

export type DraftInput = {
  hardware: { id: string; name: string; quantity_required: number | string | null; notes: string | null }[];
  cut: { id: string; name: string; material: string | null; quantity: number; dims: { label: string; mm: number | string | null; inch: number | string | null }[]; fabrication_note: string | null }[];
  print: { id: string; name: string; quantity: number | null; material: string | null; infill: string | null; supports: string | null; orientation: string | null }[];
};
export type DraftStep = { key: string; title: string; instructions: string };
export type DraftPhase = { key: string; name: string; steps: DraftStep[] };

const FINISH = /\b(stain|finish|varnish|polyurethane|poly|paint|primer|sealer|oil|wax|lacquer|shellac)\b/i;
const ADHESIVE = /\b(glue|adhesive|epoxy|cement|caulk)\b/i;
const qty = (n: number | string | null) => (n === null || n === "" ? "" : `${parseFloat(Number(n).toFixed(3))} × `);
const dimLine = (dims: DraftInput["cut"][number]["dims"]) =>
  dims
    .filter((d) => d.mm !== null || d.inch !== null)
    .map((d) => `${d.label.charAt(0).toUpperCase()}${d.label.slice(1)} ${[d.mm !== null ? fmtMm(d.mm) : null, d.inch !== null ? fmtIn(d.inch) : null].filter(Boolean).join(" / ")}`)
    .join(", ");
const blank = (label: string, v: string | null) => (v && v.trim() ? `${label}: ${v.trim()}` : `${label}: ________`);

export function draftSteps(input: DraftInput): DraftPhase[] {
  const phases: DraftPhase[] = [];
  const fasteners = input.hardware.filter((h) => !FINISH.test(h.name) && !ADHESIVE.test(h.name));
  const finishes = input.hardware.filter((h) => FINISH.test(h.name));
  const glues = input.hardware.filter((h) => ADHESIVE.test(h.name));

  if (input.hardware.length) {
    phases.push({
      key: "prepare",
      name: "Prepare",
      steps: [
        {
          key: "prepare:hardware",
          title: "Gather hardware and supplies",
          instructions: input.hardware.map((h) => `${qty(h.quantity_required)}${h.name}`).join("\n") + "\nCheck each item off in Hardware & Fasteners as it is ready.",
        },
      ],
    });
  }
  if (input.cut.length) {
    phases.push({
      key: "cut",
      name: "Cut",
      steps: input.cut.map((c) => {
        const lines = [dimLine(c.dims) || "Dimensions: ________", blank("Material", c.material)];
        if (c.fabrication_note) lines.push(c.fabrication_note);
        return { key: `cut:${c.id}`, title: `Cut ${c.quantity} × ${c.name}`, instructions: lines.join("\n") };
      }),
    });
  }
  if (input.print.length) {
    phases.push({
      key: "print",
      name: "Print",
      steps: input.print.map((p) => ({
        key: `print:${p.id}`,
        title: `Print ${p.quantity ?? 1} × ${p.name}`,
        instructions: [blank("Material", p.material), blank("Infill", p.infill), blank("Supports", p.supports), blank("Orientation", p.orientation)].join("\n"),
      })),
    });
  }
  const pieceKinds = input.cut.length + input.print.length;
  if (pieceKinds > 1) {
    phases.push({
      key: "fit",
      name: "Dry fit",
      steps: [{ key: "fit:dry", title: "Dry-fit all pieces without fasteners", instructions: "Check every joint and hole alignment before gluing or fastening. Note anything that needs trimming." }],
    });
  }
  if (pieceKinds > 0) {
    const how = [
      fasteners.length ? `Fasteners: ${fasteners.map((h) => `${qty(h.quantity_required)}${h.name}`).join("; ")}` : "Fasteners: ________ (add them under Hardware & Fasteners)",
      glues.length ? `Adhesive: ${glues.map((h) => h.name).join("; ")}` : null,
    ].filter(Boolean) as string[];
    const steps: DraftStep[] = [{ key: "assemble:main", title: "Assemble", instructions: how.join("\n") }];
    if (finishes.length) steps.push({ key: "assemble:finish", title: "Apply finish", instructions: finishes.map((h) => `${qty(h.quantity_required)}${h.name}${h.notes ? ` (${h.notes})` : ""}`).join("\n") });
    phases.push({ key: "assemble", name: "Assemble", steps });
  }
  return phases;
}
