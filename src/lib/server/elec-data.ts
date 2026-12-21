import type { NeedRow, Option } from "@/components/elec/ComponentsTab";
import type { Criterion } from "@/components/elec/CriteriaList";
import type { Experiment } from "@/components/elec/ExperimentCard";
import type { BoardRow, Row as GpioRow, TestRow } from "@/lib/gpio/rows";
import type { Step } from "@/lib/elec-project";
import type { createClient } from "@/lib/supabase/server";

// One implementation of the electronics reads, used by the Classic electronics project page and by the 2.0 tabs, so both
// show the same rows from the same tables.
type Db = Awaited<ReturnType<typeof createClient>>;

// Experiments, the components a project needs (with how many are on hand) and the inventory list used to pick one.
export async function loadElecLookups(supabase: Db, id: string): Promise<{ error: string } | { error: null; experiments: Experiment[]; need: NeedRow[]; options: Option[] }> {
  const [ex, pc, inv] = await Promise.all([
    supabase.from("project_experiments").select("id,number,name,objective,steps,expected_result,actual_result,notes,status").eq("project_id", id).order("number"),
    supabase.from("project_components").select("id,component_id,quantity_required,electronic_components(id,name,part_number,quantity_on_hand)").eq("project_id", id).is("hardware_item_id", null).not("component_id", "is", null),
    supabase.from("electronic_components").select("id,name,part_number").is("archived_at", null).order("name").limit(1000),
  ]);
  const failed = [ex, pc, inv].find((r) => r.error);
  if (failed?.error) return { error: failed.error.message };
  const experiments = (ex.data ?? []).map((e) => ({ ...e, steps: Array.isArray(e.steps) ? (e.steps as Step[]) : [] })) as unknown as Experiment[];
  const need: NeedRow[] = ((pc.data ?? []) as unknown as { id: string; component_id: string; quantity_required: number; electronic_components: { name: string; part_number: string | null; quantity_on_hand: number } | null }[])
    .map((r) => ({ id: r.id, componentId: r.component_id, name: r.electronic_components?.name ?? "Removed component", partNumber: r.electronic_components?.part_number ?? null, required: r.quantity_required, onHand: r.electronic_components?.quantity_on_hand ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const options: Option[] = (inv.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, partNumber: (c.part_number as string | null) ?? null }));
  return { error: null, experiments, need, options };
}

// The electronics details of a project (null when it is not an electronics project), and its completion criteria.
export type ElecDetailsRow = { code: string; platform: string; firmware: string; difficulty: string; category: string | null; dev_status: string; microcontroller: string | null; power_requirements: string | null; objective: string | null; enabled_tabs: string[]; template: string | null };
export async function loadElecDetails(supabase: Db, id: string): Promise<{ error: string } | { error: null; details: ElecDetailsRow | null }> {
  const r = await supabase.from("electronics_projects").select("code,platform,firmware,difficulty,category,dev_status,microcontroller,power_requirements,objective,enabled_tabs,template").eq("project_id", id).maybeSingle();
  if (r.error) return { error: r.error.message };
  return { error: null, details: (r.data as unknown as ElecDetailsRow | null) ?? null };
}
export async function loadCriteria(supabase: Db, id: string): Promise<{ error: string } | { error: null; criteria: Criterion[] }> {
  const r = await supabase.from("project_criteria").select("id,text,met,sort_order").eq("project_id", id).order("sort_order").order("created_at");
  if (r.error) return { error: r.error.message };
  return { error: null, criteria: (r.data ?? []) as unknown as Criterion[] };
}

// GPIO data. Read tolerantly: before migration 0008 the tables do not exist, so `missing` is true and the rest keeps working.
const GPIO_COLS = "id,board_id,gpio,header_pin,project_component_id,terminal,signal_name,function,direction,signal_type,logic_voltage,pull,inverted,active_low,boot_state,wire_color,bus,pwm_hz,adc_atten,experiment_id,is_draft,acknowledged,status,notes";
export async function loadGpioBase(supabase: Db, id: string, withTests: boolean): Promise<{ missing: boolean; boards: BoardRow[]; configName: string | null; rows: GpioRow[]; tests: TestRow[] }> {
  const [gb, gc, ga, gt] = await Promise.all([
    supabase.from("electronics_project_boards").select("id,name,board_key,custom_definition,esphome_board,reference_url,inventory_component_id").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("gpio_configurations").select("id,name").eq("project_id", id).order("created_at").limit(1),
    supabase.from("gpio_assignments").select(GPIO_COLS).eq("project_id", id).order("created_at"),
    withTests ? supabase.from("gpio_test_results").select("id,assignment_id,outcome,tested_at,firmware_version,expected_result,actual_result,measured_voltage,measured_state,notes").eq("project_id", id).order("tested_at", { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
  ]);
  return {
    missing: Boolean(gb.error),
    boards: (gb.data ?? []) as unknown as BoardRow[],
    configName: (gc.data?.[0]?.name as string | undefined) ?? null,
    rows: (ga.data ?? []) as unknown as GpioRow[],
    tests: (gt.data ?? []) as unknown as TestRow[],
  };
}

export async function isVacuumTemplate(supabase: Db, id: string): Promise<boolean> {
  const { data } = await supabase.from("electronics_projects").select("template").eq("project_id", id).maybeSingle();
  return data?.template === "vacuum-center";
}
