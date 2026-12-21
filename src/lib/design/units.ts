// Display units for the 3D designer. The design is always stored and computed in millimetres. Switching to inches only
// changes how numbers are shown and what a typed number means; it never changes the geometry.
export type Units = "mm" | "in";
export const MM_PER_IN = 25.4;

const trim = (n: number, dp: number) => String(parseFloat(n.toFixed(dp)));

// A length as text, in the chosen unit, without the unit name.
export const lenText = (mm: number, units: Units) => (units === "in" ? trim(mm / MM_PER_IN, 4) : trim(mm, 3));
export const lenLabel = (mm: number, units: Units) => `${lenText(mm, units)} ${units}`;

// A typed length to millimetres, or null when it is not a plain number. Inches also accept a fraction like 23 5/8.
export function parseLen(text: string, units: Units): number | null {
  const s = text.trim().replace(/\s*(mm|in|")$/i, "");
  if (!s) return null;
  let v: number | null = null;
  if (/^-?\d+(\.\d+)?$/.test(s)) v = Number(s);
  else if (units === "in") {
    const m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s) ?? /^()(\d+)\/(\d+)$/.exec(s);
    if (m && Number(m[3]) > 0) v = (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  }
  if (v === null || !Number.isFinite(v)) return null;
  const mm = units === "in" ? v * MM_PER_IN : v;
  return Math.round(mm * 1000) / 1000;
}

// An inch value for an editable field: up to 4 decimals, no trailing zeros.
export const mmToInDisplay = (mm: number) => String(parseFloat((mm / MM_PER_IN).toFixed(4)));
