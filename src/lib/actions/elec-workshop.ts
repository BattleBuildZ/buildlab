"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nextCode } from "@/lib/elec-project";
import { FN_INFO } from "@/lib/gpio/functions";
import { SMART_WORKBENCH } from "@/lib/modules/smart-workbench";
import type { WorkshopTemplate } from "@/lib/modules/template-types";
import { bad, fail, first } from "@/lib/server/modules-common";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
class Step extends Error {}

// Inserts rows and checks that every one of them came back. Throws, so the creator can remove the half-made project.
async function put(db: Db, table: string, rows: Record<string, unknown>[], cols = "id"): Promise<Record<string, unknown>[]> {
  if (rows.length === 0) return [];
  const r = await db.from(table).insert(rows).select(cols);
  if (r.error) throw new Step(bad(r.error, `Could not save ${table}.`));
  const data = (r.data ?? []) as unknown as Record<string, unknown>[];
  if (data.length !== rows.length) throw new Step(`Not every row was saved to ${table}.`);
  return data;
}

// Creates the whole project from a template: project, electronics details, modules, assemblies, hardware list, build sequence,
// boards and pin connections, measurements, checklists, review items, printed parts and firmware. If any step fails the project
// is removed again, so a half-made project is never left behind.
async function createFromTemplate(tpl: WorkshopTemplate, nameIn: string): Promise<ActionResult<{ id: string; code: string }>> {
  const supabase = await createClient();
  const used = await supabase.from("electronics_projects").select("code");
  if (used.error) return fail(bad(used.error));
  const probe = await supabase.from("project_modules").select("id", { head: true, count: "exact" });
  if (probe.error) return fail(bad(probe.error));
  const code = nextCode((used.data ?? []).map((r) => r.code as string));

  const proj = await supabase.from("projects").insert({ name: nameIn, description: tpl.description, type: "custom" }).select("id");
  if (proj.error || (proj.data ?? []).length !== 1) return fail(proj.error?.message ?? "The project was not saved.");
  const pid = proj.data![0].id as string;
  try {
    const ep = await supabase.from("electronics_projects").insert({
      project_id: pid, code, platform: "esp32", firmware: "esphome", difficulty: "advanced", category: "Workshop Automation", microcontroller: "ESP32-S3",
      power_requirements: "12 V for motors; separate regulated logic supply. Never feed 12 V into an ESP32 GPIO.", objective: tpl.objective, template: tpl.id,
    }).select("project_id");
    if (ep.error) throw new Step(ep.error.code === "23505" ? "Another project took that code at the same moment. Try again." : bad(ep.error));
    if ((ep.data ?? []).length !== 1) throw new Step("The electronics details were not saved.");

    const mods = await put(supabase, "project_modules", tpl.modules.map((m, i) => ({ project_id: pid, key: m.key, name: m.name, purpose: m.purpose, overview: m.overview, sort_order: i, status: m.key === "sander" ? "blocked" : "not_started" })), "id,key");
    const mod = new Map(mods.map((m) => [m.key as string, m.id as string]));
    const mid = (k?: string) => { if (!k) return null; const v = mod.get(k); if (!v) throw new Step(`Template refers to an unknown module (${k}).`); return v; };

    const asm = await put(supabase, "assemblies", [
      { project_id: pid, name: "Electronics", fabrication_type: "electronics", sort_order: 0 },
      { project_id: pid, name: "Cabinet", fabrication_type: "woodworking", sort_order: 1 },
      { project_id: pid, name: "Printed parts", fabrication_type: "3d_printing", sort_order: 2 },
    ], "id,name");
    const cabinet = asm.find((a) => a.name === "Cabinet")!.id as string;
    await put(supabase, "cut_list_items", [{ project_id: pid, assembly_id: cabinet, name: "Removable panel", material: null, quantity: 3, fabrication_note: "From the guide: the cabinet has three removable panels.", needs_review: true, review_note: "No size given in the One-Dial Workbench guide. Enter it when the cabinet is measured.", sort_order: 0 }]);

    const parts = await put(supabase, "bom_parts", tpl.parts.map((x, i) => ({
      project_id: pid, name: x.name, manufacturer: x.manufacturer ?? null, model: x.model ?? null, product_url: x.productUrl ?? null, datasheet_url: x.datasheetUrl ?? null, sharing: x.sharing,
      supply_volts: x.supplyVolts ?? null, logic_volts: x.logicVolts ?? null, current_a: x.currentA ?? null, peak_current_a: x.peakA ?? null, spec_status: x.spec, spec_source: x.specSource ?? null,
      compat_status: x.compat ?? "unchecked", compat_note: x.compatNote ?? null, notes: x.notes ?? null, sort_order: i,
    })), "id,sort_order");
    const partId = new Map(parts.map((r) => [tpl.parts[r.sort_order as number].name, r.id as string]));
    await put(supabase, "bom_allocations", tpl.parts.flatMap((x) => Object.entries(x.use).map(([k, qty]) => ({ project_id: pid, part_id: partId.get(x.name), module_id: mid(k), qty }))));

    const phases = await put(supabase, "build_phases", tpl.phases.map((ph, i) => ({ project_id: pid, name: ph.name, completion_criteria: ph.criteria, sort_order: i })), "id,sort_order");
    const phaseId = new Map(phases.map((r) => [tpl.phases[r.sort_order as number].key, r.id as string]));
    await put(supabase, "build_phase_deps", tpl.phases.flatMap((ph) => ph.dependsOn.map((d) => ({ project_id: pid, phase_id: phaseId.get(ph.key), depends_on_phase_id: phaseId.get(d) }))));
    let n = 0;
    await put(supabase, "build_steps", tpl.phases.flatMap((ph) => ph.steps.map((s) => ({ project_id: pid, phase_id: phaseId.get(ph.key), module_id: mid(s.module), title: s.title, instructions: s.instructions ?? null, sort_order: n++ }))));

    const cfg = await put(supabase, "gpio_configurations", [{ project_id: pid, name: "Prototype V1" }]);
    const boards = await put(supabase, "electronics_project_boards", tpl.boards.map((b, i) => ({ project_id: pid, name: b.name, board_key: b.boardKey, esphome_board: b.esphomeBoard, reference_url: b.referenceUrl ?? null, sort_order: i })), "id,sort_order");
    const boardId = new Map(boards.map((r) => [tpl.boards[r.sort_order as number].id, r.id as string]));
    await put(supabase, "gpio_assignments", tpl.pins.map((x) => ({
      project_id: pid, configuration_id: cfg[0].id, board_id: boardId.get(x.board), module_id: mid(x.module), gpio: x.gpio, signal_name: x.signal, function: x.fn,
      direction: x.fn ? FN_INFO[x.fn].dir : null, signal_type: x.fn ? FN_INFO[x.fn].type : null, logic_voltage: x.logicVoltage ?? null, pull: x.pull ?? "none", inverted: x.inverted ?? false,
      active_low: x.activeLow ?? false, boot_state: x.bootState ?? "unknown", status: x.gpio === null ? "not_assigned" : "assigned", is_draft: true, notes: x.notes ?? null,
    })));

    await put(supabase, "module_measurements", tpl.measures.map((m, i) => ({ project_id: pid, module_id: mid(m.module), kind: m.kind, label: m.label, value_mm: m.mm ?? null, value_in: m.inch ?? null, value_text: m.text ?? null, unit: m.unit ?? null, status: m.status, note: m.note ?? null, sort_order: i })));
    await put(supabase, "module_items", tpl.items.map((x, i) => ({ project_id: pid, module_id: mid(x.module), kind: x.kind, title: x.title, detail: x.detail ?? null, extra: x.extra ?? null, url: x.url ?? null, sort_order: i })));
    await put(supabase, "review_items", tpl.reviews.map((r, i) => ({ project_id: pid, module_id: mid(r.module), part_id: r.part ? partId.get(r.part) ?? null : null, kind: r.kind, subject: r.subject, detail: r.detail ?? null, source: r.source ?? null, sort_order: i })));
    await put(supabase, "print_parts", tpl.prints.map((x, i) => ({ project_id: pid, module_id: mid(x.module), name: x.name, quantity: x.quantity, material: x.material ?? null, notes: x.notes ?? null, sort_order: i })));

    for (const f of tpl.firmware) {
      const c = await put(supabase, "firmware_configs", [{ project_id: pid, module_id: mid(f.module), name: f.name, kind: f.kind, filename: f.filename, notes: f.notes ?? null }]);
      const v = await supabase.rpc("add_firmware_version", { p_config: c[0].id, p_content: f.content, p_note: f.versionNote });
      if (v.error) throw new Step(bad(v.error));
    }
  } catch (e) {
    await supabase.from("projects").delete().eq("id", pid);
    return fail(e instanceof Step ? e.message : e instanceof Error ? e.message : "The project could not be created.");
  }
  revalidatePath("/electronics/projects");
  revalidatePath("/projects");
  revalidatePath("/");
  return { ok: true, data: { id: pid, code } };
}

const nameSchema = z.string().trim().min(1, "Give the project a name.").max(120, "Keep the name under 120 characters.");

export async function createSmartWorkbench(name: unknown): Promise<ActionResult<{ id: string; code: string }>> {
  const n = nameSchema.safeParse(name ?? SMART_WORKBENCH.name);
  if (!n.success) return fail(first(n.error));
  return createFromTemplate(SMART_WORKBENCH, n.data);
}
