// Shared types for the cut list optimizer. All lengths inside the optimizer are millimetres; they are converted from the
// mm or inch value a person typed, with the exact 25.4, and never written back into the cut list.

export const MM_PER_IN = 25.4;
export const METHODS = ["piece", "board_foot", "linear_foot", "linear_inch", "sheet", "square_foot", "package", "lot", "cubic_meter"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABEL: Record<Method, string> = {
  piece: "Per piece", board_foot: "Per board foot", linear_foot: "Per linear foot", linear_inch: "Per linear inch", sheet: "Per sheet",
  square_foot: "Per square foot", package: "Per package", lot: "Per lot", cubic_meter: "Per cubic meter",
};
// Offered in this version. Sheet, lot and cubic-metre pricing are stored but belong to the sheet goods and hardwood phases.
export const OFFERED_METHODS: Method[] = ["piece", "board_foot", "linear_foot", "linear_inch", "square_foot", "package"];

export type Objective = "cost" | "waste" | "boards" | "inventory" | "cuts" | "balanced";
export const OBJECTIVE_LABEL: Record<Objective, string> = {
  cost: "Lowest total purchase cost", waste: "Least material waste", boards: "Fewest boards", inventory: "Prioritize existing inventory", cuts: "Fewest cuts", balanced: "Balanced",
};
export const OFFERED_OBJECTIVES: Objective[] = ["cost", "waste", "boards", "inventory"];

export type PartIn = {
  id: string; name: string; material: string; qty: number;
  lengthMm: number | null; widthMm: number | null; thicknessMm: number | null;
  notes: string[];   // things the person should look at: a missing size, mm and inches that disagree
};

export type Pricing = {
  method: Method; unitPrice: number | null; packageQty: number | null; minPurchase: number | null;
  shipping: number | null; taxPct: number | null; discountPct: number | null; billingThicknessMm: number | null;
};

export type StockIn = {
  id: string; material: string; supplier: string | null; url: string | null;
  thicknessMm: number | null; widthMm: number | null; lengthMm: number | null;
  typedIn?: { thickness: number | null; width: number | null; length: number | null };   // inch values as typed, used only for labels
  available: number | null; owned: boolean; active: boolean; kind: "linear" | "sheet" | "hardwood"; pricing: Pricing;
};

export type Settings = { objective: Objective; kerfMm: number; endTrimMm: number; minOffcutMm: number; preferOwned: boolean };
export const DEFAULT_SETTINGS: Settings = { objective: "cost", kerfMm: 3.175, endTrimMm: 0, minOffcutMm: 0, preferOwned: true };

export type Seg = { kind: "trim" | "part" | "kerf" | "offcut" | "waste" | "leftover"; startMm: number; endMm: number; partId?: string; name?: string };
export type Bin = {
  id: string;                 // B001
  stockId: string; material: string; label: string; lengthMm: number; owned: boolean; group: string;
  items: { partId: string; name: string; lengthMm: number; startMm: number; unit: number }[];
  segs: Seg[];
};
export type Line = {
  stockId: string; material: string; supplier: string | null; url: string | null; label: string; method: Method; owned: boolean;
  used: number; purchase: number; spare: number;
  material$: number | null; discount$: number | null; shipping$: number | null; tax$: number | null; total$: number | null;   // what you pay (0 when owned)
  value$: number | null;                                                                                                   // what owned stock is worth
  provisional: boolean;                                                                                                    // price or size missing
};
export type Unassigned = { partId: string; name: string; qty: number; reason: string };
export type Plan = {
  objective: Objective; title: string; bins: Bin[]; lines: Line[]; unassigned: Unassigned[];
  metrics: {
    boards: number; partCount: number; partLengthMm: number; stockLengthMm: number; kerfMm: number; trimMm: number; leftoverMm: number;
    reusableMm: number; wasteMm: number; classified: boolean; utilization: number; cuts: number; owned: number;
    cash: number; ownedValue: number; provisional: boolean;
  };
  proof: "heuristic" | "board_count_minimum";
  wins: Objective[];
};
export type Problem = { parts: PartIn[]; stock: StockIn[]; settings: Settings };
