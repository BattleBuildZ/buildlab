import { z } from "zod";

// The portable guide format (schema version 1) plus the internal shape every import is turned into.
export const RESOURCE_KINDS = ["component", "code", "board", "file", "wiring", "model", "test", "part", "tool", "link", "video", "pdf", "image"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export const BLOCK_TYPES = ["text", "warning", "action", "resource", "media", "troubleshooting", "note"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export type DocBlock = { id: string; type: BlockType; text: string; resourceId?: string; locator?: string; payload?: Record<string, unknown> };
export type DocCheck = { id: string; text: string; required: boolean; kind?: "check" | "reading" | "count"; unit?: string; min?: number; max?: number };
export type DocStep = { id: string; title: string; group?: string; instructions?: string; optional?: boolean; requires: string[]; blocks: DocBlock[]; checks: DocCheck[] };
export type DocResource = { id: string; kind: ResourceKind; title: string; path?: string; url?: string; content?: string };
export type Doc = { sourceKey: string; projectTitle: string; resources: DocResource[]; steps: DocStep[]; unstructured?: boolean; warnings?: string[] };

export type Issue = { path: string; message: string; stepId?: string };

const ID = /^[a-z0-9][a-z0-9_-]*$/;
const id = z.string().min(1).regex(ID, "Use lowercase letters, digits, hyphen and underscore.");
const text = z.string().min(1);

const blockSchema = z.object({
  id, type: z.enum(["text", "warning", "action", "resource"]), text, resourceId: id.optional(), locator: z.string().min(1).optional(),
}).strict().superRefine((b, ctx) => {
  if (b.type === "resource") { if (!b.resourceId) ctx.addIssue({ code: "custom", path: ["resourceId"], message: "A resource block needs a resourceId." }); }
  else {
    if (b.resourceId !== undefined) ctx.addIssue({ code: "custom", path: ["resourceId"], message: "Only a resource block can have a resourceId." });
    if (b.locator !== undefined) ctx.addIssue({ code: "custom", path: ["locator"], message: "Only a resource block can have a locator." });
  }
});
const checkSchema = z.object({ id, text, required: z.boolean() }).strict();
const stepSchema = z.object({
  id, title: text, requires: z.array(id).refine((a) => new Set(a).size === a.length, "Each required step can be listed once."),
  blocks: z.array(blockSchema).min(1), checks: z.array(checkSchema),
}).strict();
const resourceSchema = z.object({ id, kind: z.enum(["component", "code", "board", "file", "wiring", "model", "test"]), title: text, path: z.string().min(1).optional() }).strict();
export const guideSchema = z.object({
  schemaVersion: z.literal(1), sourceKey: id, projectTitle: text, resources: z.array(resourceSchema), steps: z.array(stepSchema).min(1),
}).strict();

// ---- paths and active content
export function unsafePath(p: string): string | null {
  if (p.includes("\0")) return "A path cannot contain a null character.";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p) || p.startsWith("//")) return "A path inside the package cannot be a URL or a drive.";
  if (p.startsWith("/") || p.includes("\\")) return "A path must be relative and use forward slashes.";
  if (p.split("/").some((s) => s === ".." || s === ".")) return "A path cannot climb out of the package.";
  return null;
}
const ACTIVE = /<\s*(script|iframe|object|embed)\b|javascript:|data:\s*text\/html|\bon[a-z]+\s*=\s*["']/i;
export const hasActiveContent = (s: string) => ACTIVE.test(s);

// ---- locators: a short text form that is stored as a structured value
export type Locator = { page?: number; from_s?: number; to_s?: number; lines?: [number, number]; section?: string; pins?: string[] };
export function parseLocator(raw: string): Locator | null {
  const out: Locator = {};
  for (const part of raw.split(/[;&]\s*/).map((s) => s.trim()).filter(Boolean)) {
    const [k, v = ""] = [part.slice(0, part.indexOf("=") < 0 ? part.length : part.indexOf("=")), part.includes("=") ? part.slice(part.indexOf("=") + 1) : ""];
    if (k === "page" && /^\d{1,5}$/.test(v) && Number(v) >= 1) out.page = Number(v);
    else if (k === "t" && /^\d+(\.\d+)?(-\d+(\.\d+)?)?$/.test(v)) { const [a, b] = v.split("-"); out.from_s = Number(a); if (b !== undefined) out.to_s = Number(b); if (b !== undefined && Number(b) < Number(a)) return null; }
    else if (k === "lines" && /^\d+(-\d+)?$/.test(v)) { const [a, b] = v.split("-").map(Number); const hi = b ?? a; if (a < 1 || hi < a) return null; out.lines = [a, hi]; }
    else if (k === "section" && v.length > 0 && v.length <= 120) out.section = v;
    else if (k === "pins" && /^[A-Za-z0-9_]+(,[A-Za-z0-9_]+)*$/.test(v)) out.pins = v.split(",");
    else return null;
  }
  return Object.keys(out).length ? out : null;
}
export function formatLocator(l: Locator | null | undefined): string {
  if (!l) return "";
  const p: string[] = [];
  if (l.page) p.push(`page=${l.page}`);
  if (l.from_s !== undefined) p.push(`t=${l.from_s}${l.to_s !== undefined ? `-${l.to_s}` : ""}`);
  if (l.lines) p.push(`lines=${l.lines[0]}${l.lines[1] !== l.lines[0] ? `-${l.lines[1]}` : ""}`);
  if (l.section) p.push(`section=${l.section}`);
  if (l.pins?.length) p.push(`pins=${l.pins.join(",")}`);
  return p.join("; ");
}
export function describeLocator(l: Locator | null | undefined): string {
  if (!l) return "";
  const p: string[] = [];
  if (l.page) p.push(`page ${l.page}`);
  if (l.from_s !== undefined) p.push(`from ${fmtTime(l.from_s)}${l.to_s !== undefined ? ` to ${fmtTime(l.to_s)}` : ""}`);
  if (l.lines) p.push(l.lines[0] === l.lines[1] ? `line ${l.lines[0]}` : `lines ${l.lines[0]} to ${l.lines[1]}`);
  if (l.section) p.push(`section “${l.section}”`);
  if (l.pins?.length) p.push(`pins ${l.pins.join(", ")}`);
  return p.join(", ");
}
export function fmtTime(s: number): string { const m = Math.floor(s / 60), r = Math.round(s % 60); return `${m}:${String(r).padStart(2, "0")}`; }

// ---- validation of a portable guide (JSON). Schema first, then the rules a schema cannot express.
export function validateGuide(raw: unknown): { ok: true; doc: Doc } | { ok: false; errors: Issue[] } {
  const parsed = guideSchema.safeParse(raw);
  const errors: Issue[] = [];
  const steps = Array.isArray((raw as { steps?: unknown })?.steps) ? ((raw as { steps: { id?: unknown }[] }).steps) : [];
  const stepAt = (path: PropertyKey[]) => { if (path[0] === "steps" && typeof path[1] === "number") { const s = steps[path[1]]; return typeof s?.id === "string" ? s.id : undefined; } return undefined; };
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      const path = i.path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("").replace(/^\./, "");
      let message = i.message;
      if (i.code === "unrecognized_keys") message = `Unknown field: ${(i as unknown as { keys: string[] }).keys.join(", ")}. The portable format only allows its documented fields.`;
      errors.push({ path, message, stepId: stepAt(i.path) });
    }
    return { ok: false, errors };
  }
  const g = parsed.data;
  const dup = (kind: string, ids: string[], path: (i: number) => string, stepOf?: (i: number) => string | undefined) => {
    const seen = new Set<string>();
    ids.forEach((x, i) => { if (seen.has(x)) errors.push({ path: path(i), message: `Duplicate ${kind} id "${x}".`, stepId: stepOf?.(i) }); seen.add(x); });
  };
  dup("resource", g.resources.map((r) => r.id), (i) => `resources[${i}].id`);
  dup("step", g.steps.map((s) => s.id), (i) => `steps[${i}].id`, (i) => g.steps[i].id);
  const blocks = g.steps.flatMap((s, si) => s.blocks.map((b, bi) => ({ id: b.id, path: `steps[${si}].blocks[${bi}].id`, step: s.id })));
  dup("block", blocks.map((b) => b.id), (i) => blocks[i].path, (i) => blocks[i].step);
  const checks = g.steps.flatMap((s, si) => s.checks.map((c, ci) => ({ id: c.id, path: `steps[${si}].checks[${ci}].id`, step: s.id })));
  dup("check", checks.map((b) => b.id), (i) => checks[i].path, (i) => checks[i].step);
  const stepIds = new Set(g.steps.map((s) => s.id)), resIds = new Set(g.resources.map((r) => r.id));
  g.steps.forEach((s, si) => {
    s.requires.forEach((r, ri) => {
      if (r === s.id) errors.push({ path: `steps[${si}].requires[${ri}]`, message: "A step cannot require itself.", stepId: s.id });
      else if (!stepIds.has(r)) errors.push({ path: `steps[${si}].requires[${ri}]`, message: `Unknown step "${r}".`, stepId: s.id });
    });
    s.blocks.forEach((b, bi) => {
      if (b.resourceId && !resIds.has(b.resourceId)) errors.push({ path: `steps[${si}].blocks[${bi}].resourceId`, message: `Unknown resource "${b.resourceId}".`, stepId: s.id });
      if (b.locator && !parseLocator(b.locator)) errors.push({ path: `steps[${si}].blocks[${bi}].locator`, message: `Cannot read locator "${b.locator}". Use page=4, t=95 or t=95-120, lines=10-20, section=name or pins=D2,D3.`, stepId: s.id });
    });
  });
  g.resources.forEach((r, i) => { if (r.path) { const e = unsafePath(r.path); if (e) errors.push({ path: `resources[${i}].path`, message: e }); } });
  // active content anywhere in the text fields
  const scan = (v: string, path: string, stepId?: string) => { if (hasActiveContent(v)) errors.push({ path, message: "Active content (script, frame or javascript: link) is not allowed.", stepId }); };
  scan(g.projectTitle, "projectTitle");
  g.resources.forEach((r, i) => { scan(r.title, `resources[${i}].title`); if (r.path) scan(r.path, `resources[${i}].path`); });
  g.steps.forEach((s, si) => { scan(s.title, `steps[${si}].title`, s.id); s.blocks.forEach((b, bi) => scan(b.text, `steps[${si}].blocks[${bi}].text`, s.id)); s.checks.forEach((c, ci) => scan(c.text, `steps[${si}].checks[${ci}].text`, s.id)); });
  // dependency cycles
  const req = new Map(g.steps.map((s) => [s.id, s.requires.filter((r) => stepIds.has(r) && r !== s.id)]));
  const state = new Map<string, 1 | 2>();
  const cyc: string[] = [];
  const visit = (n: string, trail: string[]): boolean => {
    if (state.get(n) === 2) return false;
    if (state.get(n) === 1) { cyc.push(...trail.slice(trail.indexOf(n)), n); return true; }
    state.set(n, 1);
    for (const m of req.get(n) ?? []) if (visit(m, [...trail, n])) return true;
    state.set(n, 2);
    return false;
  };
  for (const s of g.steps) if (visit(s.id, [])) { errors.push({ path: "steps", message: `The steps wait on each other in a loop: ${cyc.join(" → ")}.`, stepId: cyc[0] }); break; }
  if (errors.length) return { ok: false, errors };
  const doc: Doc = {
    sourceKey: g.sourceKey, projectTitle: g.projectTitle,
    resources: g.resources.map((r) => ({ id: r.id, kind: r.kind, title: r.title, ...(r.path ? { path: r.path } : {}) })),
    steps: g.steps.map((s) => ({ id: s.id, title: s.title, requires: s.requires, blocks: s.blocks.map((b) => ({ id: b.id, type: b.type, text: b.text, ...(b.resourceId ? { resourceId: b.resourceId } : {}), ...(b.locator ? { locator: b.locator } : {}) })), checks: s.checks.map((c) => ({ id: c.id, text: c.text, required: c.required })) })),
  };
  return { ok: true, doc };
}

export function validateGuideText(text: string): { ok: true; doc: Doc } | { ok: false; errors: Issue[] } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { return { ok: false, errors: [{ path: "", message: `This is not valid JSON: ${(e as Error).message}` }] }; }
  const v = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof v === "number" && v !== 1) return { ok: false, errors: [{ path: "schemaVersion", message: `This guide uses schema version ${v}. This BuildLab reads version 1.` }] };
  return validateGuide(raw);
}

// Stable text fingerprint (for "unchanged source" and per-item digests).
export function digest(s: string): string {
  let h1 = 0xdeadbeef ^ 0, h2 = 0x41c6ce57 ^ 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}
export const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "step";
