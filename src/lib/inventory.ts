// Shop-wide inventory: the categories, the shapes the screens share, and small formatting helpers.
import type { IconName } from "@/components/buildlab/icons";

export const CATEGORIES = [
  { key: "wood", label: "Wood & sheet goods", icon: "ruler", tint: "#fbe7ae", units: ["pcs"] },
  { key: "hardware", label: "Hardware & fasteners", icon: "gear", tint: "#c8e6ff", units: ["pcs", "box", "pack"] },
  { key: "resin", label: "Resin", icon: "printer", tint: "#dcd6ff", units: ["ml", "L", "bottle"] },
  { key: "filament", label: "Filament", icon: "route", tint: "#f3d4ed", units: ["spool", "g", "kg"] },
  { key: "finishes", label: "Finishes & adhesives", icon: "button", tint: "#fbd3bc", units: ["bottle", "can", "ml", "L", "tube"] },
  { key: "abrasives", label: "Abrasives & blades", icon: "tools", tint: "#c9ecdd", units: ["pcs", "sheet", "pack"] },
  { key: "electronics", label: "Electronics parts", icon: "chip", tint: "#ffdfa5", units: ["pcs", "m", "reel"] },
  { key: "other", label: "Other", icon: "box", tint: "#dde5e0", units: ["pcs"] },
] as const satisfies readonly { key: string; label: string; icon: IconName; tint: string; units: readonly string[] }[];
export type CategoryKey = (typeof CATEGORIES)[number]["key"];
export const ITEM_CATEGORIES = CATEGORIES.filter((c) => c.key !== "wood");
export const categoryOf = (k: string) => CATEGORIES.find((c) => c.key === k) ?? CATEGORIES[CATEGORIES.length - 1];
export const UNIT_SUGGESTIONS = ["pcs", "mm", "in", "m", "ft", "ml", "L", "g", "kg", "oz", "spool", "bottle", "can", "box", "pack", "sheet", "reel"];

// "i:<id>" is a shop item, "w:<id>" is wood from the cut optimizer's stock.
export const itemKey = (id: string) => `i:${id}`;
export const woodKey = (id: string) => `w:${id}`;
export const KEY_RE = /^([iw]):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export function splitKey(k: string): { item: string | null; stock: string | null } | null {
  const m = KEY_RE.exec(k);
  return m ? (m[1] === "i" ? { item: m[2], stock: null } : { item: null, stock: m[2] }) : null;
}

export type InvRow = {
  key: string; source: "item" | "wood"; id: string; category: CategoryKey; name: string; details: string | null; unit: string;
  quantity: number | null; lowAt: number | null; location: string | null; supplier: string | null; url: string | null; notes: string | null; archived: boolean;
};
export type InvMove = { id: string; delta: number; after: number; reason: string; note: string | null; at: string; project: string | null; step: string | null };
export type InvLink = { id: string; key: string; name: string; unit: string; quantity: number; onHand: number | null; category: CategoryKey };
export type InvChoice = { key: string; name: string; unit: string; category: CategoryKey; onHand: number | null };
export type InvStepData = { links: Record<string, InvLink[]>; choices: InvChoice[] };

export const INVENTORY_SETUP = "Inventory needs one database update first. Open the pending file supabase/pending/0017_shop_inventory.sql, run it once in the Supabase SQL editor, then reload this page.";

// 12, 12.5, 0.25 (never 12.000)
export const fmtQty = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? "–" : String(parseFloat(n.toFixed(3))));
export const withUnit = (n: number | null | undefined, unit: string) => `${fmtQty(n)} ${unit}`;
export const isLow = (r: Pick<InvRow, "quantity" | "lowAt">) => r.quantity !== null && (r.quantity <= 0 || (r.lowAt !== null && r.quantity <= r.lowAt));
export const REASON_LABEL: Record<string, string> = { start: "Starting amount", use: "Used", add: "Added", count: "Count corrected", step: "Used in a step", step_undo: "Put back (step reopened)" };
