// Cut list CSV. One row per cut list row, with separate, clearly labelled millimetre and inch columns. The numbers are
// the stored cut list values: nothing is converted here, so a blank inch cell stays blank.
import { csvLine } from "@/lib/electronics";

export type CsvCutRow = {
  name: string;
  material: string | null;
  group: string;
  quantity: number;
  done: number;
  fabrication_note: string | null;
  needs_review: boolean;
  review_note: string | null;
  dims: { label: string; mm: number | string | null; inch: number | string | null }[];
};

const STD = ["length", "width", "thickness", "diameter"] as const;
const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? "" : String(parseFloat(Number(v).toFixed(4))));

export const CUT_CSV_COLUMNS = [
  "Part", "Material", "Group", "Quantity", "Done",
  "Length (mm)", "Width (mm)", "Thickness (mm)", "Diameter (mm)",
  "Length (in)", "Width (in)", "Thickness (in)", "Diameter (in)",
  "Other dimensions", "Notes", "Needs review",
] as const;

export function cutListCsv(rows: CsvCutRow[]): string {
  const lines = [csvLine([...CUT_CSV_COLUMNS])];
  for (const r of rows) {
    const by = (label: string) => r.dims.find((d) => d.label.trim().toLowerCase() === label);
    const other = r.dims
      .filter((d) => !STD.includes(d.label.trim().toLowerCase() as (typeof STD)[number]))
      .map((d) => `${d.label}: ${[d.mm !== null && d.mm !== "" ? `${num(d.mm)} mm` : "", d.inch !== null && d.inch !== "" ? `${num(d.inch)} in` : ""].filter(Boolean).join(" / ")}`)
      .join("; ");
    lines.push(
      csvLine([
        r.name, r.material ?? "", r.group, r.quantity, `${r.done} of ${r.quantity}`,
        ...STD.map((k) => num(by(k)?.mm)),
        ...STD.map((k) => num(by(k)?.inch)),
        other, r.fabrication_note ?? "", r.needs_review ? r.review_note || "Yes" : "",
      ]),
    );
  }
  return lines.join("\r\n");
}
