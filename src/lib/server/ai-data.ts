import type { ContextData } from "@/lib/ai/context";
import { aiFlag, availableProviders, modelFor, providerAvailable } from "@/lib/ai/providers";
import type { Level, Mode, ProviderId } from "@/lib/ai/types";
import { PROVIDERS } from "@/lib/ai/types";
import { isLocalDatabase } from "@/lib/ai/local-db";
import { isMissing } from "./db";
import { isSetup, loadBuild, type Supa } from "./build-data";

export const AI_SETUP = "The AI assistant is not set up on this database yet. Take a backup, then run migration 0013 (see docs/buildlab.md).";

// The mock provider is a test aid. It is only ever usable against a local database.
export function providerUsable(p: ProviderId): boolean {
  if (!providerAvailable(p)) return false;
  return p !== "mock" || isLocalDatabase();
}
export const usableProviders = () => availableProviders().filter(providerUsable);

export type AiSettings = { enabled: boolean; provider: ProviderId; model: string; level: Level; limitCents: number; hasRow: boolean };
export type AiStatus =
  | { state: "off"; reason: string }                // the server switch (BUILDLAB_AI) is off
  | { state: "setup"; reason: string }              // migration 0013 is not applied
  | {
    state: "ready"; settings: AiSettings; providers: ProviderId[]; projectEnabled: boolean; spentMicros: number;
    problem: string | null;                        // why the assistant cannot answer right now, if it cannot
  };

const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); };

export async function spentThisMonth(supabase: Supa): Promise<number> {
  const r = await supabase.rpc("ai_month_spend_micros");
  if (r.error) throw new Error(r.error.message);
  return Number(r.data ?? 0);
}

export async function loadSettings(supabase: Supa): Promise<{ settings: AiSettings } | { setup: true }> {
  const r = await supabase.from("ai_settings").select("enabled,provider,model,default_level,monthly_limit_cents").maybeSingle();
  if (r.error) { if (isMissing(r.error)) return { setup: true }; throw new Error(r.error.message); }
  const provider = (PROVIDERS as readonly string[]).includes(r.data?.provider ?? "") ? (r.data!.provider as ProviderId) : (usableProviders()[0] ?? "anthropic");
  return { settings: { enabled: !!r.data?.enabled, provider, model: modelFor(provider, r.data?.model), level: (r.data?.default_level as Level) ?? "beginner", limitCents: r.data?.monthly_limit_cents ?? 500, hasRow: !!r.data } };
}

export async function loadStatus(supabase: Supa, projectId: string | null): Promise<AiStatus> {
  if (!aiFlag()) return { state: "off", reason: "The AI assistant is switched off on this server." };
  const s = await loadSettings(supabase);
  if ("setup" in s) return { state: "setup", reason: AI_SETUP };
  let projectEnabled = true;
  if (projectId) {
    const p = await supabase.from("project_ai_settings").select("enabled").eq("project_id", projectId).maybeSingle();
    if (p.error && !isMissing(p.error)) throw new Error(p.error.message);
    projectEnabled = p.data ? !!p.data.enabled : true;
  }
  const providers = usableProviders();
  let problem: string | null = null;
  if (!s.settings.enabled) problem = "The assistant is turned off. Turn it on in Settings.";
  else if (!projectEnabled) problem = "The assistant is turned off for this project. Turn it on from the project's Overview.";
  else if (!providers.includes(s.settings.provider)) problem = `No API key is set on the server for ${s.settings.provider === "mock" ? "the test provider" : s.settings.provider}. Add it to the server settings, or choose another provider in Settings.`;
  return { state: "ready", settings: s.settings, providers, projectEnabled, spentMicros: await spentThisMonth(supabase), problem };
}

// Everything the assistant may be shown about a project. Each source is optional: a missing table just means that section is empty.
export async function loadContextData(supabase: Supa, projectId: string, stepId: string | null): Promise<ContextData | null> {
  const b = await loadBuild(supabase, projectId);
  if (!b || isSetup(b)) return null;
  const opt = async <T,>(q: PromiseLike<{ data: T | null; error: { code?: string; message?: string } | null }>, fallback: T): Promise<T> => {
    const r = await q;
    if (r.error) { if (isMissing(r.error)) return fallback; throw new Error(r.error.message); }
    return r.data ?? fallback;
  };
  const [hw, cut, gpio, docs, inv, mem] = await Promise.all([
    opt(supabase.from("hardware_items").select("name,quantity_required,quantity_acquired,notes,product_url,is_ready,unit_price").eq("project_id", projectId).order("sort_order", { ascending: true }).limit(200), [] as { name: string; quantity_required: number | null; quantity_acquired: number | null; notes: string | null; product_url: string | null; is_ready: boolean | null; unit_price: number | null }[]),
    opt(supabase.from("cut_list_items").select("id,name,material,quantity,fabrication_note,cut_item_dimensions(label,mm,inch,sort_order)").eq("project_id", projectId).order("sort_order").limit(300), [] as { id: string; name: string; material: string | null; quantity: number; fabrication_note: string | null; cut_item_dimensions: { label: string; mm: number | null; inch: number | null; sort_order: number }[] }[]),
    opt(supabase.from("gpio_assignments").select("signal_name,gpio,function,terminal,status,logic_voltage,is_draft").eq("project_id", projectId).order("gpio").limit(120), [] as { signal_name: string | null; gpio: number; function: string | null; terminal: string | null; status: string | null; logic_voltage: number | null; is_draft: boolean | null }[]),
    opt(supabase.from("project_documents").select("title").eq("project_id", projectId).order("created_at").limit(60), [] as { title: string }[]),
    opt(supabase.from("electronic_components").select("name,part_number,quantity_on_hand,logic_level_voltage").is("archived_at", null).order("name").limit(80), [] as { name: string; part_number: string | null; quantity_on_hand: number | null; logic_level_voltage: number | null }[]),
    opt(supabase.from("project_memory").select("kind,title,detail,value_mm").eq("project_id", projectId).is("archived_at", null).order("created_at").limit(100), [] as { kind: string; title: string; detail: string | null; value_mm: number | string | null }[]),
  ]);

  // Code: current versions of code resources, the ones used by the selected step first.
  const sel = b.steps.find((s) => s.id === stepId) ?? null;
  const used = new Set((sel?.blocks ?? []).map((x) => x.resourceId).filter(Boolean));
  const code = b.resources.filter((r) => r.kind === "code" && !r.archived && r.currentRevision > 0).sort((a, c) => Number(used.has(c.id)) - Number(used.has(a.id)) || Number(c.path?.startsWith("preview/") ?? false) * -1 - Number(a.path?.startsWith("preview/") ?? false) * -1).slice(0, 4);
  const codeExcerpts: ContextData["codeExcerpts"] = [];
  if (code.length) {
    const revs = await opt(supabase.from("resource_revisions").select("resource_id,revision,body").in("resource_id", code.map((c) => c.id)), [] as { resource_id: string; revision: number; body: string | null }[]);
    for (const c of code) {
      const r = revs.find((x) => x.resource_id === c.id && x.revision === c.currentRevision);
      if (r?.body) codeExcerpts.push({ title: c.title, revision: c.currentRevision, text: r.body.length > 9000 ? r.body.slice(0, 9000) + "\n… (shortened)" : r.body });
    }
  }
  return {
    project: { id: b.project.id, name: b.project.name, description: b.project.description, status: b.project.status, features: b.project.features },
    steps: b.steps.filter((s) => !s.archived), selectedStepId: sel?.id ?? null, results: b.results,
    resourceTitles: b.resources.filter((r) => !r.archived).map((r) => ({ id: r.id, kind: r.kind, title: r.title })),
    codeExcerpts,
    hardware: hw.map((h) => ({ name: h.name, required: h.quantity_required, acquired: h.quantity_acquired, ready: !!h.is_ready, notes: h.notes, unitPrice: h.unit_price, url: h.product_url })),
    cut: cut.map((c) => ({ name: c.name, material: c.material, quantity: c.quantity, note: c.fabrication_note, dims: [...c.cut_item_dimensions].sort((a, d) => a.sort_order - d.sort_order).map((d) => ({ label: d.label, mm: d.mm, inch: d.inch })) })),
    inventory: inv.map((c) => ({ name: c.name, partNumber: c.part_number, onHand: c.quantity_on_hand, logicVoltage: c.logic_level_voltage })),
    gpio: gpio.filter((g) => !g.is_draft).map((g) => ({ signal: g.signal_name, gpio: g.gpio, fn: g.function, terminal: g.terminal, status: g.status, logicVoltage: g.logic_voltage })),
    documents: docs.map((d) => d.title),
    memory: mem.map((m) => ({ kind: m.kind, title: m.title, detail: m.detail, mm: m.value_mm === null ? null : Number(m.value_mm) })),
  };
}
export { monthStart };
export type { Mode };
