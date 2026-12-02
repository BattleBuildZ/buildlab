import type { Plan } from "@/lib/optimizer/types";

export type RunView = {
  id: string; name: string; objective: string; status: "draft" | "approved" | "superseded"; proof: string;
  progress: Record<string, boolean>; approvedAt: string | null; createdAt: string; outdated: boolean; plan: Plan;
};
export type PurchaseView = {
  id: string; material: string; supplier: string | null; productUrl: string | null; stockLabel: string; qtyNeeded: number; qtyPurchase: number; pricingMethod: string; owned: boolean;
  estTotal: number | null; status: "needed" | "owned" | "ordered" | "received" | "cancelled"; actualTotal: number | null; actualNote: string | null;
};
export type HardwareView = { id: string; name: string; required: number; acquired: number; unitPrice: number | null };
