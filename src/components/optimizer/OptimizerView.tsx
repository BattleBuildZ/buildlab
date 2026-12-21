import { notFound } from "next/navigation";
import OptimizerClient from "@/components/optimizer/OptimizerClient";
import type { HardwareView, PurchaseView, RunView } from "@/components/optimizer/types";
import { purchaseLines } from "@/lib/hardware/unified";
import { loadUnifiedHardware } from "@/lib/server/hardware-data";
import { inputHash } from "@/lib/optimizer/hash";
import type { Plan } from "@/lib/optimizer/types";
import { isMissing, loadProblem, SETUP } from "@/lib/server/optimizer-data";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

// One implementation, shared by classic BuildLab and the 2.0 Design tab. `id` must already be a valid uuid.
export default async function OptimizerView({ id, backHref, cutListHref }: { id: string; backHref?: string; cutListHref?: string }) {
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();

  const loaded = await loadProblem(supabase, id);
  if (!loaded.ok) {
    return (
      <div className="stack">
        <h1>Cut list optimizer</h1>
        <div className="error" role="alert">{loaded.error === SETUP ? SETUP : `Could not load the optimizer: ${loaded.error}`}</div>
      </div>
    );
  }
  const active = { ...loaded.problem, stock: loaded.problem.stock.filter((s) => s.active) };
  const hash = inputHash(active);

  const [runsRes, uni] = await Promise.all([
    supabase.from("cut_optimizer_runs").select("id,name,objective,input_hash,proof,status,progress,approved_at,created_at,result").eq("project_id", id).order("created_at", { ascending: false }).limit(30),
    loadUnifiedHardware(supabase, id),
  ]);
  if (runsRes.error && !isMissing(runsRes.error)) return <div className="error" role="alert">Could not load saved plans: {runsRes.error.message}</div>;
  // The project's hardware lines and its Smart Workbench parts, counted once each (a close match is counted once), as in Components.
  const num = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
  const hardware: HardwareView[] = purchaseLines(
    uni.items.map((h) => ({ id: h.id, name: h.name, required: num(h.quantity_required), acquired: num(h.quantity_acquired), unitPrice: num(h.unit_price), productUrl: h.product_url, componentId: h.component_id ?? null })),
    uni.parts.map((p) => ({ id: p.id, sharing: p.sharing, unitPrice: p.unitPrice, owned: p.qtyOwned, allocations: p.allocations, archived: p.archived, hold: p.hold, packSize: p.packSize, name: p.name, productUrl: p.productUrl, inventoryComponentId: p.inventoryComponentId ?? null })),
  );

  const runs: RunView[] = (runsRes.data ?? []).map((r) => ({
    id: r.id as string, name: r.name as string, objective: r.objective as string, status: r.status as RunView["status"], proof: r.proof as string,
    progress: (r.progress ?? {}) as Record<string, boolean>, approvedAt: (r.approved_at as string | null) ?? null, createdAt: r.created_at as string,
    outdated: r.input_hash !== hash, plan: r.result as Plan,
  }));
  const approved = runs.find((r) => r.status === "approved");
  let purchases: PurchaseView[] = [];
  if (approved) {
    const p = await supabase.from("cut_purchases").select("id,material,supplier,product_url,stock_label,qty_needed,qty_purchase,pricing_method,owned,est_total,status,actual_total,actual_note").eq("run_id", approved.id).order("sort_order");
    if (p.error) return <div className="error" role="alert">Could not load the purchasing list: {p.error.message}</div>;
    purchases = (p.data ?? []).map((x) => ({
      id: x.id as string, material: x.material as string, supplier: (x.supplier as string | null) ?? null, productUrl: (x.product_url as string | null) ?? null, stockLabel: x.stock_label as string,
      qtyNeeded: x.qty_needed as number, qtyPurchase: x.qty_purchase as number, pricingMethod: x.pricing_method as string, owned: Boolean(x.owned),
      estTotal: x.est_total === null ? null : Number(x.est_total), status: x.status as PurchaseView["status"], actualTotal: x.actual_total === null ? null : Number(x.actual_total), actualNote: (x.actual_note as string | null) ?? null,
    }));
  }

  return (
    <OptimizerClient
      backHref={backHref}
      cutListHref={cutListHref}
      project={{ id, name: project.name }}
      parts={loaded.problem.parts}
      stock={loaded.stockRows}
      settings={loaded.problem.settings}
      runs={runs}
      purchases={purchases}
      hardware={hardware}
    />
  );
}
