"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BOARD_BY_KEY, buildCustomBoard, resolveBoard, type BoardDef } from "@/lib/gpio/boards";
import { BOOT_STATES, FN_INFO, FUNCTIONS, type Status } from "@/lib/gpio/functions";
import { errorsOf, invalidatesTests, validate, type Assign } from "@/lib/gpio/validate";
import { toAssign, type Row } from "@/lib/gpio/rows";
import { VACUUM_REQUIREMENTS } from "@/lib/gpio/vacuum";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

const id = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
const SETUP = "The GPIO Manager is not set up yet. Run migration 0008 in the Supabase SQL editor, then reload.";
const missing = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || /Could not find the table|does not exist/i.test(e.message ?? "")));
const bad = (e: { code?: string; message?: string }) => (missing(e) ? SETUP : e.message ?? "The change was not saved.");

function refresh(projectId: string) {
  revalidatePath(`/electronics/projects/${projectId}`);
  revalidatePath(`/electronics/projects`);
  revalidatePath(`/v2/projects/${projectId}/wiring`); // the same editor is the Wiring tab in 2.0
}

type Db = Awaited<ReturnType<typeof createClient>>;

async function ensureConfig(supabase: Db, projectId: string): Promise<{ id: string } | { error: string }> {
  const have = await supabase.from("gpio_configurations").select("id").eq("project_id", projectId).order("created_at").limit(1);
  if (have.error) return { error: bad(have.error) };
  if (have.data?.length) return { id: have.data[0].id as string };
  const ins = await supabase.from("gpio_configurations").insert({ project_id: projectId, name: "Prototype V1" }).select("id");
  if (ins.error || (ins.data ?? []).length !== 1) return { error: ins.error ? bad(ins.error) : "The configuration was not created." };
  return { id: ins.data![0].id as string };
}

async function boardOf(supabase: Db, projectId: string, boardId: string): Promise<{ def: BoardDef; name: string } | { error: string }> {
  const { data, error } = await supabase.from("electronics_project_boards").select("id,name,board_key,custom_definition").eq("id", boardId).eq("project_id", projectId).maybeSingle();
  if (error) return { error: bad(error) };
  if (!data) return { error: "That board no longer exists." };
  const def = resolveBoard(data.board_key as string, data.custom_definition);
  if (!def) return { error: "This board's definition is no longer available." };
  return { def, name: data.name as string };
}

/* ------------------------------------------------------------------ boards */

const boardSchema = z.object({
  boardKey: z.string().max(60),
  name: z.string().trim().min(1, "Give the board a name.").max(80, "Keep the name under 80 characters."),
  esphomeBoard: z.string().trim().max(80).optional(),
  referenceUrl: z.string().trim().max(500).refine((v) => v === "" || /^https?:\/\//i.test(v), "The reference link must start with http:// or https://").optional(),
  inventoryComponentId: z.string().uuid().nullable().optional(),
  custom: z.object({ name: z.string().trim().max(80), mcu: z.string().max(20), pins: z.string().max(6000) }).optional(),
});

export async function addProjectBoard(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const p = boardSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const b = p.data;
  let custom: unknown = null;
  if (b.boardKey === "custom") {
    if (!b.custom) return fail("Describe the custom board.");
    const built = buildCustomBoard({ name: b.custom.name || b.name, mcu: b.custom.mcu, pins: b.custom.pins });
    if (!built.ok) return fail(built.error);
    custom = { name: built.board.name, mcu: built.board.mcu, headers: built.board.headers };
  } else if (!BOARD_BY_KEY.has(b.boardKey)) return fail("Choose a board from the list.");
  const supabase = await createClient();
  const cfg = await ensureConfig(supabase, projectId);
  if ("error" in cfg) return fail(cfg.error);
  const n = await supabase.from("electronics_project_boards").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  const ins = await supabase.from("electronics_project_boards").insert({
    project_id: projectId, name: b.name, board_key: b.boardKey, custom_definition: custom, esphome_board: b.esphomeBoard || null,
    reference_url: b.referenceUrl || null, inventory_component_id: b.inventoryComponentId ?? null, sort_order: n.count ?? 0,
  }).select("id");
  if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? bad(ins.error) : "The board was not added.");
  refresh(projectId);
  return { ok: true, data: { id: ins.data![0].id as string } };
}

export async function updateProjectBoard(projectId: string, boardId: string, input: unknown): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(boardId).success) return fail("Unknown item.");
  const p = boardSchema.pick({ name: true, esphomeBoard: true, referenceUrl: true }).safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const { data, error } = await supabase.from("electronics_project_boards").update({ name: p.data.name, esphome_board: p.data.esphomeBoard || null, reference_url: p.data.referenceUrl || null }).eq("id", boardId).eq("project_id", projectId).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? bad(error) : "That board no longer exists.");
  refresh(projectId);
  return { ok: true };
}

export async function removeProjectBoard(projectId: string, boardId: string, alsoRemoveConnections = false): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(boardId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const n = await supabase.from("gpio_assignments").select("id", { count: "exact", head: true }).eq("board_id", boardId);
  if (n.error) return fail(bad(n.error));
  if ((n.count ?? 0) > 0 && !alsoRemoveConnections) return fail(`This board has ${n.count} pin connection${n.count === 1 ? "" : "s"}. Confirm to remove them too.`);
  const { data, error } = await supabase.from("electronics_project_boards").delete().eq("id", boardId).eq("project_id", projectId).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? bad(error) : "That board no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ assignments */

const assignSchema = z.object({
  boardId: z.string().uuid(),
  gpio: z.number().int().min(0).max(255).nullable(),
  headerPin: z.string().max(20).nullable().optional(),
  projectComponentId: z.string().uuid().nullable().optional(),
  terminal: z.string().trim().max(80).optional(),
  signalName: z.string().trim().min(1, "Name what this connection does, for example Router button.").max(120, "Keep the name under 120 characters."),
  fn: z.enum(FUNCTIONS).nullable(),
  logicVoltage: z.number().min(0, "Voltage cannot be negative.").max(60, "Voltage must be 60 or less.").nullable().optional(),
  pull: z.enum(["none", "up", "down"]),
  inverted: z.boolean().optional(),
  activeLow: z.boolean().optional(),
  bootState: z.enum(BOOT_STATES),
  wireColor: z.string().trim().max(40).optional(),
  bus: z.string().trim().max(40).optional(),
  pwmHz: z.number().int().min(1).max(1000000).nullable().optional(),
  adcAtten: z.string().trim().max(20).optional(),
  experimentId: z.string().uuid().nullable().optional(),
  isDraft: z.boolean().optional(),
  acks: z.record(z.string().max(40), z.string().max(300)).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const ROW = "id,board_id,gpio,header_pin,project_component_id,terminal,signal_name,function,direction,signal_type,logic_voltage,pull,inverted,active_low,boot_state,wire_color,bus,pwm_hz,adc_atten,experiment_id,is_draft,acknowledged,status,notes";

export async function saveAssignment(projectId: string, assignmentId: string | null, input: unknown): Promise<ActionResult<{ id: string; warnings: string[] }>> {
  if (!id.safeParse(projectId).success || (assignmentId !== null && !id.safeParse(assignmentId).success)) return fail("Unknown item.");
  const p = assignSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const a = p.data;
  if (a.gpio !== null && !a.fn) return fail("Choose what this pin does.");
  const supabase = await createClient();
  const board = await boardOf(supabase, projectId, a.boardId);
  if ("error" in board) return fail(board.error);
  const cfg = await ensureConfig(supabase, projectId);
  if ("error" in cfg) return fail(cfg.error);

  const prevRes = assignmentId ? await supabase.from("gpio_assignments").select(ROW).eq("id", assignmentId).eq("project_id", projectId).maybeSingle() : null;
  if (prevRes?.error) return fail(bad(prevRes.error));
  if (assignmentId && !prevRes?.data) return fail("That connection no longer exists.");
  const prev = (prevRes?.data ?? null) as unknown as Row | null;
  if (prev && prev.board_id !== a.boardId) return fail("A connection cannot move to another board. Delete it and add it there.");

  const others = await supabase.from("gpio_assignments").select(ROW + ",project_components(electronic_components(name))").eq("board_id", a.boardId).eq("configuration_id", cfg.id);
  if (others.error) return fail(bad(others.error));
  let compName: string | null = null;
  if (a.projectComponentId) {
    const pc = await supabase.from("project_components").select("electronic_components(name)").eq("id", a.projectComponentId).eq("project_id", projectId).maybeSingle();
    if (pc.error || !pc.data) return fail("That component is not part of this project.");
    compName = ((pc.data as unknown as { electronic_components: { name: string } | null }).electronic_components?.name) ?? null;
  }
  const candidate: Assign = { id: assignmentId ?? "new", gpio: a.gpio, fn: a.fn, signal: a.signalName, componentName: compName, logicVoltage: a.logicVoltage ?? null, pull: a.pull, bootState: a.bootState, bus: a.bus || null, status: "assigned", isDraft: a.isDraft ?? false, acknowledged: a.acks ?? {} };
  const list: Assign[] = [...((others.data ?? []) as unknown as (Row & { project_components: { electronic_components: { name: string } | null } | null })[]).filter((r) => r.id !== assignmentId).map((r) => toAssign(r, r.project_components?.electronic_components?.name)), candidate];
  const issues = validate(board.def, list).get(candidate.id) ?? [];
  const errs = errorsOf(issues);
  if (errs.length && !a.isDraft) return fail(`${errs.map((e) => e.message).join(" ")} Fix this, or save it as a draft.`);
  // Only keep acknowledgements for warnings that still apply.
  const live = new Set(issues.filter((i) => i.severity === "warning").map((i) => i.code));
  const acknowledged = Object.fromEntries(Object.entries(a.acks ?? {}).filter(([k, v]) => live.has(k) && v.trim()).map(([k, v]) => [k, v.trim()]));

  const next = {
    board_id: a.boardId, configuration_id: cfg.id, project_id: projectId, gpio: a.gpio, header_pin: a.headerPin ?? null,
    project_component_id: a.projectComponentId ?? null, terminal: a.terminal || null, signal_name: a.signalName,
    function: a.fn, direction: a.fn ? ({ input: "input", output: "output", bidirectional: "bidirectional" } as const)[FN_INFO[a.fn].dir] : null, signal_type: a.fn ? FN_INFO[a.fn].type : null,
    logic_voltage: a.logicVoltage ?? null, pull: a.pull, inverted: a.inverted ?? false, active_low: a.activeLow ?? false, boot_state: a.bootState,
    wire_color: a.wireColor || null, bus: a.bus || null, pwm_hz: a.pwmHz ?? null, adc_atten: a.adcAtten || null, experiment_id: a.experimentId ?? null,
    is_draft: a.isDraft ?? false, acknowledged, notes: a.notes || null,
  };

  let status: Status = a.gpio === null ? "not_assigned" : prev && prev.status !== "not_assigned" ? prev.status : "assigned";
  let invalidated = false;
  if (prev && a.gpio !== null && ["passed", "failed", "ready_for_testing"].includes(prev.status)) {
    const before = { gpio: prev.gpio, fn: prev.function, project_component_id: prev.project_component_id, terminal: prev.terminal, pull: prev.pull, inverted: prev.inverted, active_low: prev.active_low, boot_state: prev.boot_state, logic_voltage: prev.logic_voltage === null ? null : Number(prev.logic_voltage), bus: prev.bus, pwm_hz: prev.pwm_hz };
    const after = { gpio: next.gpio, fn: next.function, project_component_id: next.project_component_id, terminal: next.terminal, pull: next.pull, inverted: next.inverted, active_low: next.active_low, boot_state: next.boot_state, logic_voltage: next.logic_voltage, bus: next.bus, pwm_hz: next.pwm_hz };
    if (invalidatesTests(before, after)) { status = "retest_required"; invalidated = true; }
  }

  let savedId = assignmentId;
  if (assignmentId) {
    const up = await supabase.from("gpio_assignments").update({ ...next, status }).eq("id", assignmentId).eq("project_id", projectId).select("id");
    if (up.error || (up.data ?? []).length !== 1) return fail(up.error ? bad(up.error) : "The connection was not saved.");
  } else {
    const ins = await supabase.from("gpio_assignments").insert({ ...next, status }).select("id");
    if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? bad(ins.error) : "The connection was not saved.");
    savedId = ins.data![0].id as string;
  }
  // A passed experiment that depends on a changed pin has to be looked at again.
  if (invalidated) {
    const exps = [...new Set([prev?.experiment_id, next.experiment_id].filter(Boolean) as string[])];
    if (exps.length) await supabase.from("project_experiments").update({ status: "retest_required" }).in("id", exps).eq("status", "passed");
  }
  refresh(projectId);
  return { ok: true, data: { id: savedId as string, warnings: issues.filter((i) => i.severity === "warning" && !acknowledged[i.code]).map((i) => i.message) } };
}

export async function deleteAssignment(projectId: string, assignmentId: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(assignmentId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gpio_assignments").delete().eq("id", assignmentId).eq("project_id", projectId).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? bad(error) : "That connection no longer exists.");
  refresh(projectId);
  return { ok: true };
}

export async function setAssignmentStatus(projectId: string, assignmentId: string, status: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(assignmentId).success) return fail("Unknown item.");
  if (!["assigned", "wired", "ready_for_testing", "retest_required"].includes(status)) return fail("Passed and Failed are recorded by testing the pin.");
  const supabase = await createClient();
  const cur = await supabase.from("gpio_assignments").select("gpio,function").eq("id", assignmentId).eq("project_id", projectId).maybeSingle();
  if (cur.error || !cur.data) return fail(cur.error ? bad(cur.error) : "That connection no longer exists.");
  if (cur.data.gpio === null) return fail("Give this connection a pin first.");
  const { data, error } = await supabase.from("gpio_assignments").update({ status }).eq("id", assignmentId).eq("project_id", projectId).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? bad(error) : "The status was not saved.");
  refresh(projectId);
  return { ok: true };
}

const testSchema = z.object({
  outcome: z.enum(["passed", "failed"]),
  testedAt: z.string().max(40).optional(),
  firmwareVersion: z.string().trim().max(80).optional(),
  expected: z.string().trim().max(2000).optional(),
  actual: z.string().trim().max(2000).optional(),
  measuredVoltage: z.number().min(-60).max(60).nullable().optional(),
  measuredState: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function recordPinTest(projectId: string, assignmentId: string, input: unknown): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(assignmentId).success) return fail("Unknown item.");
  const p = testSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const t = p.data;
  const supabase = await createClient();
  const cur = await supabase.from("gpio_assignments").select("id,gpio,function,signal_name,board_id,terminal,electronics_project_boards(name),project_components(electronic_components(name))").eq("id", assignmentId).eq("project_id", projectId).maybeSingle();
  if (cur.error || !cur.data) return fail(cur.error ? bad(cur.error) : "That connection no longer exists.");
  const row = cur.data as unknown as { gpio: number | null; function: string | null; signal_name: string; terminal: string | null; electronics_project_boards: { name: string } | null; project_components: { electronic_components: { name: string } | null } | null };
  if (row.gpio === null) return fail("Give this connection a pin before testing it.");
  const when = t.testedAt ? new Date(t.testedAt) : new Date();
  if (Number.isNaN(when.getTime())) return fail("The test date is not valid.");
  const ins = await supabase.from("gpio_test_results").insert({
    project_id: projectId, assignment_id: assignmentId, outcome: t.outcome, tested_at: when.toISOString(), firmware_version: t.firmwareVersion || null,
    expected_result: t.expected || null, actual_result: t.actual || null, measured_voltage: t.measuredVoltage ?? null, measured_state: t.measuredState || null, notes: t.notes || null,
    snapshot: { board: row.electronics_project_boards?.name ?? null, gpio: row.gpio, function: row.function, signal: row.signal_name, terminal: row.terminal, component: row.project_components?.electronic_components?.name ?? null },
  }).select("id");
  if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? bad(ins.error) : "The test result was not saved.");
  const up = await supabase.from("gpio_assignments").update({ status: t.outcome }).eq("id", assignmentId).eq("project_id", projectId).select("id");
  if (up.error || (up.data ?? []).length !== 1) return fail("The result was recorded, but the status did not change. Reload and set it again.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ ELEC-001 connection requirements */

export async function addVacuumRequirements(projectId: string, boardId: string): Promise<ActionResult<{ added: number }>> {
  if (!id.safeParse(projectId).success || !id.safeParse(boardId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const ep = await supabase.from("electronics_projects").select("template").eq("project_id", projectId).maybeSingle();
  if (ep.error || !ep.data) return fail(ep.error ? bad(ep.error) : "This is not an electronics project.");
  if (ep.data.template !== "vacuum-center") return fail("These requirements belong to the ESPHome Vacuum Center project.");
  const board = await boardOf(supabase, projectId, boardId);
  if ("error" in board) return fail(board.error);
  const cfg = await ensureConfig(supabase, projectId);
  if ("error" in cfg) return fail(cfg.error);
  const have = await supabase.from("gpio_assignments").select("signal_name").eq("board_id", boardId).eq("configuration_id", cfg.id);
  if (have.error) return fail(bad(have.error));
  const names = new Set((have.data ?? []).map((r) => r.signal_name as string));
  const rows = VACUUM_REQUIREMENTS.filter((r) => !names.has(r.signal)).map((r) => ({
    project_id: projectId, configuration_id: cfg.id, board_id: boardId, signal_name: r.signal, function: r.fn, notes: r.notes || null, status: "not_assigned", is_draft: true,
    direction: r.fn ? FN_INFO[r.fn].dir : null, signal_type: r.fn ? FN_INFO[r.fn].type : null,
  }));
  if (!rows.length) return { ok: true, data: { added: 0 } };
  const ins = await supabase.from("gpio_assignments").insert(rows).select("id");
  if (ins.error || (ins.data ?? []).length !== rows.length) return fail(ins.error ? bad(ins.error) : "Not every requirement was added.");
  refresh(projectId);
  return { ok: true, data: { added: rows.length } };
}
