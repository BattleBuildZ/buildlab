import type { ModuleRef, PartView } from "@/components/modules/Hardware";
import type { ModuleStatus } from "@/lib/modules/types";
import { isMissing, SETUP } from "@/lib/server/modules-common";
import type { createClient } from "@/lib/supabase/server";

// Reads shared by the module pages. Not a "use server" module. Before migration 0010 the tables are missing: that is reported as SETUP.
type Supa = Awaited<ReturnType<typeof createClient>>;
export type ModuleRow = ModuleRef & { purpose: string | null; overview: string | null; status: ModuleStatus; sort: number; inactive: boolean };
export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string; setup: boolean };
const err = (e: { code?: string; message?: string }): { ok: false; error: string; setup: boolean } => (isMissing(e) ? { ok: false, error: SETUP, setup: true } : { ok: false, error: e.message ?? "Could not load.", setup: false });
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function loadModules(supabase: Supa, projectId: string): Promise<Loaded<ModuleRow[]>> {
  // inactive_at is from migration 0011. Before it, every module counts as active.
  const base = "id,key,name,purpose,overview,status,sort_order";
  let r = await supabase.from("project_modules").select(`${base},inactive_at`).eq("project_id", projectId).order("sort_order").order("created_at");
  if (r.error && isMissing(r.error)) r = (await supabase.from("project_modules").select(base).eq("project_id", projectId).order("sort_order").order("created_at")) as typeof r;
  if (r.error) return err(r.error);
  return { ok: true, data: (r.data ?? []).map((m) => ({ id: m.id as string, key: m.key as string, name: m.name as string, purpose: (m.purpose as string | null) ?? null, overview: (m.overview as string | null) ?? null, status: m.status as ModuleStatus, sort: m.sort_order as number, inactive: Boolean((m as Record<string, unknown>).inactive_at) })) };
}

export async function loadParts(supabase: Supa, projectId: string): Promise<Loaded<PartView[]>> {
  // pack_size, measured_fit, archived_at and archive_reason are from migration 0011; before it the list loads without them.
  const base = "id,name,image_url,manufacturer,model,product_url,datasheet_url,sharing,qty_owned,unit_price,supply_volts,logic_volts,current_a,peak_current_a,spec_status,spec_source,compat_status,compat_note,status,hold_purchase,notes,inventory_component_id";
  const q = (cols: string) => supabase.from("bom_parts").select(cols).eq("project_id", projectId).order("sort_order").order("created_at");
  const [p0, a] = await Promise.all([q(`${base},pack_size,measured_fit,archived_at,archive_reason`), supabase.from("bom_allocations").select("part_id,module_id,qty").eq("project_id", projectId)]);
  const p = p0.error && isMissing(p0.error) ? await q(base) : p0;
  if (p.error) return err(p.error);
  if (a.error) return err(a.error);
  const by = new Map<string, { moduleId: string; qty: number }[]>();
  for (const x of a.data ?? []) by.set(x.part_id as string, [...(by.get(x.part_id as string) ?? []), { moduleId: x.module_id as string, qty: Number(x.qty) }]);
  return {
    ok: true,
    data: ((p.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      id: r.id as string, name: r.name as string, imageUrl: (r.image_url as string | null) ?? null, manufacturer: (r.manufacturer as string | null) ?? null, model: (r.model as string | null) ?? null,
      productUrl: (r.product_url as string | null) ?? null, datasheetUrl: (r.datasheet_url as string | null) ?? null, sharing: r.sharing as PartView["sharing"], qtyOwned: Number(r.qty_owned),
      unitPrice: n(r.unit_price), supplyVolts: n(r.supply_volts), logicVolts: n(r.logic_volts), currentA: n(r.current_a), peakA: n(r.peak_current_a), specStatus: r.spec_status as PartView["specStatus"],
      specSource: (r.spec_source as string | null) ?? null, compat: r.compat_status as PartView["compat"], compatNote: (r.compat_note as string | null) ?? null, status: r.status as PartView["status"],
      hold: Boolean(r.hold_purchase), notes: (r.notes as string | null) ?? null, allocations: by.get(r.id as string) ?? [],
      packSize: n(r.pack_size), measuredFit: (r.measured_fit as string | null) ?? null, archived: Boolean(r.archived_at), archiveReason: (r.archive_reason as string | null) ?? null, inventoryComponentId: (r.inventory_component_id as string | null) ?? null,
    })),
  };
}

// ---- Smart Workbench records that 2.0 shows inside Testing, Code and Build. One reader and one mapper for both versions.
import type { FirmwareView } from "@/components/modules/Firmware";
import type { ItemView } from "@/components/modules/ItemsPanel";
import type { MeasureView } from "@/components/modules/MeasurePanel";
import type { ReviewView } from "@/components/modules/Review";

export const itemView = (r: Record<string, unknown>): ItemView => ({ result: (r.result as ItemView["result"] | undefined), observed: (r.observed as string | null | undefined) ?? null, operator: (r.operator as string | null | undefined) ?? null, testedOn: (r.tested_on as string | null | undefined) ?? null, firmwareVersion: (r.firmware_version as string | null | undefined) ?? null, evidenceUrl: (r.evidence_url as string | null | undefined) ?? null, group: (r.group_label as string | null | undefined) ?? null, id: r.id as string, title: r.title as string, detail: (r.detail as string | null) ?? null, extra: (r.extra as string | null) ?? null, url: (r.url as string | null) ?? null, done: Boolean(r.done_at) });

export const measureView = (r: Record<string, unknown>): MeasureView => ({ id: r.id as string, kind: r.kind as MeasureView["kind"], label: r.label as string, mm: r.value_mm === null ? null : Number(r.value_mm), inch: r.value_in === null ? null : Number(r.value_in), text: (r.value_text as string | null) ?? null, unit: (r.unit as string | null) ?? null, status: r.status as MeasureView["status"], note: (r.note as string | null) ?? null });

export const reviewView = (r: Record<string, unknown>): ReviewView => ({ id: r.id as string, moduleId: (r.module_id as string | null) ?? null, partName: ((r.bom_parts as unknown as { name: string } | null)?.name) ?? null, kind: r.kind as ReviewView["kind"], subject: r.subject as string, detail: (r.detail as string | null) ?? null, source: (r.source as string | null) ?? null, resolved: Boolean(r.resolved_at), resolution: (r.resolution as string | null) ?? null });

export const firmwareView = (c: Record<string, unknown>): FirmwareView => ({ id: c.id as string, name: c.name as string, kind: c.kind as FirmwareView["kind"], filename: c.filename as string, notes: (c.notes as string | null) ?? null, moduleId: (c.module_id as string | null) ?? null, versions: ((c.firmware_versions ?? []) as { version: number; content: string; note: string | null; created_at: string }[]).map((v) => ({ version: v.version, content: v.content, note: v.note, at: v.created_at })).sort((a, b) => b.version - a.version) });

export type ModuleChecks = { module: ModuleRow; tests: ItemView[]; problems: ItemView[]; measures: MeasureView[] };

// Each module's checks (tests and troubleshooting) and measurements. Empty when the project has no modules, or before migration 0010.
export async function loadModuleChecks(supabase: Supa, projectId: string): Promise<Loaded<ModuleChecks[]>> {
  const mods = await loadModules(supabase, projectId);
  if (!mods.ok) return mods;
  if (mods.data.length === 0) return { ok: true, data: [] };
  const ids = mods.data.map((m) => m.id);
  const itemCols = "id,module_id,kind,title,detail,extra,url,done_at";
  const itemQ = (cols: string) => supabase.from("module_items").select(cols).in("module_id", ids).in("kind", ["test", "troubleshooting"]).order("sort_order").order("created_at");
  let items = await itemQ(`${itemCols},group_label,result,observed,operator,tested_on,firmware_version,evidence_url`);
  if (items.error && isMissing(items.error)) items = await itemQ(itemCols);
  const meas = await supabase.from("module_measurements").select("id,module_id,kind,label,value_mm,value_in,value_text,unit,status,note").in("module_id", ids).order("sort_order").order("created_at");
  if (items.error) return err(items.error);
  if (meas.error) return err(meas.error);
  const rows = (items.data ?? []) as unknown as Record<string, unknown>[];
  const mrows = (meas.data ?? []) as unknown as Record<string, unknown>[];
  return { ok: true, data: mods.data.map((m) => ({ module: m, tests: rows.filter((r) => r.module_id === m.id && r.kind === "test").map(itemView), problems: rows.filter((r) => r.module_id === m.id && r.kind === "troubleshooting").map(itemView), measures: mrows.filter((r) => r.module_id === m.id).map(measureView) })) };
}

export async function loadFirmware(supabase: Supa, projectId: string): Promise<Loaded<FirmwareView[]>> {
  const f = await supabase.from("firmware_configs").select("id,name,kind,filename,notes,module_id,updated_at,firmware_versions(version,content,note,created_at)").eq("project_id", projectId).order("created_at");
  if (f.error) return err(f.error);
  return { ok: true, data: ((f.data ?? []) as unknown as Record<string, unknown>[]).map(firmwareView) };
}
