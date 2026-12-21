import { csvLine } from "@/lib/electronics";
import { loadProjectName, safeFile } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The purchasing list of the approved plan. Estimates are as planned; actual cost and status are what you entered since.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!uuid.test(id)) return new Response("Not found.", { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return new Response("Sign in first.", { status: 401 });
  const project = await loadProjectName(supabase, id);
  if (!project) return new Response("That project was not found.", { status: 404 });
  const run = await supabase.from("cut_optimizer_runs").select("id,name").eq("project_id", id).eq("status", "approved").maybeSingle();
  if (run.error) return new Response(run.error.message, { status: 500 });
  if (!run.data) return new Response("There is no approved plan yet.", { status: 404 });
  const p = await supabase.from("cut_purchases").select("material,stock_label,supplier,product_url,qty_needed,qty_purchase,pricing_method,owned,est_material,est_discount,est_shipping,est_tax,est_total,status,actual_total,actual_note").eq("run_id", run.data.id as string).order("sort_order");
  if (p.error) return new Response(p.error.message, { status: 500 });
  const head = ["Material", "Stock size (mm and in)", "Supplier", "Link", "Boards used", "Boards to buy", "Priced", "Owned", "Estimate: material", "Estimate: discount", "Estimate: shipping", "Estimate: tax", "Estimate: total", "Status", "Actual cost", "Note"];
  const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const lines = [csvLine(head), ...(p.data ?? []).map((r) => csvLine([r.material, r.stock_label, r.supplier, r.product_url, r.qty_needed, r.qty_purchase, r.pricing_method, r.owned ? "yes" : "no", r.est_material, r.est_discount, r.est_shipping, r.est_tax, r.est_total, r.status, r.actual_total, r.actual_note].map(cell)))];
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${safeFile(project.name)}-purchasing.csv"`,
      "cache-control": "no-store",
    },
  });
}
