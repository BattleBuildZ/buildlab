import { type Doc, type DocBlock, type DocCheck, type DocResource, type DocStep, digest, formatLocator, parseLocator } from "./guide";
import { between } from "./sortkey";

// ---------------------------------------------------------------- what the project holds now (read by the server)
export type ExBlock = { id: string; type: string; text: string; resourceId: string | null; locator: string; payload: Record<string, unknown>; quantity?: number | null; qtyKind?: string; captured?: number | null };
export type ExCheck = { id: string; text: string; required: boolean; kind: "check" | "reading" | "count"; unit: string | null; min: number | null; max: number | null };
export type ExStep = { id: string; revision: number; title: string; group: string | null; groupId: string | null; instructions: string | null; optional: boolean; archived: boolean; sortKey: string | null; blocks: ExBlock[]; checks: ExCheck[]; requires: string[] };
export type ExResource = { id: string; kind: string; title: string; url: string | null; path: string | null; currentRevision: number; body: string | null; archived: boolean };
export type MapRow = { type: "step" | "block" | "check" | "resource" | "group"; externalId: string; internalId: string; snapshot: unknown; digest: string | null };
export type ImportState = { steps: ExStep[]; resources: ExResource[]; groups: { id: string; name: string }[]; map: MapRow[]; lastDigest: string | null };

export type Choice = "mine" | "incoming" | "both";
export type Choices = {
  step: Record<string, Choice>;            // per step with a conflict (default: mine)
  match: Record<string, string>;           // incoming step ext -> existing step id, or "new"
  resource: Record<string, string>;        // incoming resource ext -> existing resource id, or "new"
  resourceConflict: Record<string, "mine" | "incoming">;
  allowIncomplete: boolean;
};
export const NO_CHOICES: Choices = { step: {}, match: {}, resource: {}, resourceConflict: {}, allowIncomplete: false };
export type Destination = { mode: "sequence"; after: "start" | "end" | string } | { mode: "step"; stepId: string };

// ---------------------------------------------------------------- what the screen shows
export type Candidate = { id: string; title: string; exact: boolean };
export type StepView = {
  ext: string; title: string; internalId: string | null; status: "new" | "unchanged" | "updated" | "kept" | "conflict" | "archived" | "review";
  changes: string[]; kept: string[]; conflicts: { field: string; label: string; mine: string; incoming: string }[];
  candidates: Candidate[]; needsReview: boolean; incomplete: string[];
};
export type ResourceView = { ext: string; title: string; kind: string; status: "new" | "linked" | "updated" | "unchanged" | "kept" | "conflict" | "review" | "missing"; candidates: Candidate[]; needsReview: boolean; missingFile: boolean; conflict: { mine: string; incoming: string } | null; note?: string };
export type PlanView = {
  sourceUnchanged: boolean; steps: StepView[]; resources: ResourceView[];
  missing: { kind: string; title: string }[]; groupsNew: string[];
  counts: { newSteps: number; updated: number; unchanged: number; kept: number; conflicts: number; archived: number; newResources: number; revisions: number };
  unresolved: number; blockers: string[]; canApply: boolean; warnings: string[]; hasChanges: boolean;
};

type RpcStep = { id: string; create: boolean; sort_key?: string; expected_revision?: number; doc: Record<string, unknown> };
export type RpcPlan = {
  groups: { id: string; name: string; create: boolean }[];
  resources: { id: string; create: boolean; kind: string; title: string; url?: string; path?: string; metadata?: Record<string, unknown>; body?: string; expected_revision?: number }[];
  steps: RpcStep[]; requires: { step: string; requires: string[] }[];
  map: { type: string; external_id: string; internal_id: string; snapshot: unknown; digest: string }[];
  undo: { created_steps: string[]; created_resources: string[]; created_children: string[]; updated_steps: { id: string; doc: unknown }[] };
  summary: Record<string, number>;
};
export type Plan = { view: PlanView; rpc: RpcPlan | null };

// ---------------------------------------------------------------- helpers
export const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 1));
export function similarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  x.forEach((w) => { if (y.has(w)) n++; });
  return n / (x.size + y.size - n);
}
// Deep equality that ignores key order: the database (jsonb) hands snapshots back with their keys reordered.
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, canon(x)])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const sortedStrings = (a: string[]) => [...a].sort();

type BlockForm = { type: string; text: string; res: string | null; loc: string; payload?: Record<string, unknown> };
type CheckForm = { text: string; required: boolean; kind: string; unit: string | null; min: number | null; max: number | null };
type Content = { title: string; group: string | null; instructions: string | null; optional: boolean; requires: string[]; blocks: Record<string, BlockForm>; blockOrder: string[]; checks: Record<string, CheckForm>; checkOrder: string[] };

const locForm = (l: string | undefined | null) => { const p = l ? parseLocator(l) : null; return p ? formatLocator(p) : ""; };
const incBlock = (b: DocBlock, resExt: (e: string | undefined) => string | null): BlockForm => ({ type: b.type, text: b.text, res: b.resourceId ? resExt(b.resourceId) : null, loc: locForm(b.locator), ...(b.payload && Object.keys(b.payload).length ? { payload: b.payload } : {}) });
const incCheck = (c: DocCheck): CheckForm => ({ text: c.text, required: c.required, kind: c.kind ?? "check", unit: c.unit ?? null, min: c.min ?? null, max: c.max ?? null });
const label = (f: BlockForm | undefined) => (f ? `${f.type}: ${f.text}` : "(removed)");

// ---------------------------------------------------------------- the planner
export function buildImportPlan(args: {
  state: ImportState; doc: Doc; files: Record<string, string>; dest: Destination; choices: Choices; sourceDigest: string; newId: () => string;
}): Plan {
  const { state, doc, files, dest, choices, newId } = args;
  const warnings: string[] = [...(doc.warnings ?? [])];
  const mapGet = (type: MapRow["type"], ext: string) => state.map.find((m) => m.type === type && m.externalId === ext);
  const stepById = new Map(state.steps.map((s) => [s.id, s]));
  const resById = new Map(state.resources.map((r) => [r.id, r]));
  const sourceUnchanged = state.lastDigest !== null && state.lastDigest === args.sourceDigest;

  // ---- resources first (steps point at them)
  const resInternal = new Map<string, string>();   // ext -> internal id
  const resViews: ResourceView[] = [];
  const rpcRes: RpcPlan["resources"] = [];
  const map: RpcPlan["map"] = [];
  const undo: RpcPlan["undo"] = { created_steps: [], created_resources: [], created_children: [], updated_steps: [] };
  const claimedRes = new Set<string>();
  const contentFor = (r: DocResource): string | null => {
    if (r.content !== undefined) return r.content;
    if (!r.path) return null;
    if (files[r.path] !== undefined) return files[r.path];
    const base = r.path.split("/").pop() ?? "";
    const hits = Object.keys(files).filter((p) => p === base || p.endsWith(`/${base}`) || p.split("/").pop() === base);
    return hits.length === 1 ? files[hits[0]] : null;
  };
  for (const r of doc.resources) {
    const mapped = mapGet("resource", r.id);
    const existing = mapped ? resById.get(mapped.internalId) : undefined;
    const body = contentFor(r);
    const wantsFile = (r.kind === "code" || r.kind === "file") && !!r.path;
    let id: string | null = null, create = false, status: ResourceView["status"] = "new", needsReview = false, conflict: ResourceView["conflict"] = null, note: string | undefined;
    let candidates: Candidate[] = [];
    if (existing && !existing.archived) { id = existing.id; status = "unchanged"; }
    else {
      const chosen = choices.resource[r.id];
      candidates = state.resources.filter((x) => !x.archived && !claimedRes.has(x.id) && x.kind === r.kind && norm(x.title) === norm(r.title) && !state.map.some((m) => m.type === "resource" && m.internalId === x.id && m.externalId !== r.id)).map((x) => ({ id: x.id, title: x.title, exact: true }));
      if (candidates.length && chosen === undefined) { needsReview = true; status = "review"; id = null; }
      else if (chosen && chosen !== "new" && candidates.some((c) => c.id === chosen)) { id = chosen; status = "linked"; }
      else { create = true; id = newId(); status = "new"; }
    }
    if (id) claimedRes.add(id);
    let missingFile = false;
    let rev: number | undefined, newBody: string | undefined;
    if (id && !create && existing) {
      const cur = existing.body ?? "";
      if (body !== null) {
        const incD = digest(body), curD = digest(cur), baseD = mapped?.digest ?? null;
        if (incD === curD) { status = status === "linked" ? "linked" : "unchanged"; }
        else if (baseD === curD || existing.currentRevision === 0) { status = "updated"; newBody = body; rev = existing.currentRevision; }
        else if (baseD === incD) { status = "kept"; note = "You changed this file; the source has not."; }
        else {
          const pick = choices.resourceConflict[r.id];
          conflict = { mine: cur.slice(0, 400), incoming: body.slice(0, 400) };
          if (pick === "incoming") { status = "updated"; newBody = body; rev = existing.currentRevision; conflict = null; }
          else if (pick === "mine") { status = "kept"; conflict = null; }
          else { status = "conflict"; needsReview = true; }
        }
      } else if (wantsFile && existing.currentRevision === 0) missingFile = true;
    } else if (create) {
      if (body !== null) newBody = body; else if (wantsFile) missingFile = true;
      rev = 0;
    }
    if (id) {
      resInternal.set(r.id, id);
      if (create || newBody !== undefined) {
        rpcRes.push({ id, create, kind: r.kind, title: r.title, ...(r.url ? { url: r.url } : {}), ...(r.path ? { path: r.path } : {}), metadata: {}, ...(newBody !== undefined ? { body: newBody, expected_revision: rev ?? 0 } : {}) });
        if (create) undo.created_resources.push(id);
      }
      // what the source said about this file, kept so the next import can tell your edits from its changes
      const dg = body !== null ? digest(body) : (mapped?.digest ?? digest(r.title));
      if (!mapped || mapped.internalId !== id || mapped.digest !== dg) map.push({ type: "resource", external_id: r.id, internal_id: id, snapshot: { title: r.title }, digest: dg });
    }
    resViews.push({ ext: r.id, title: r.title, kind: r.kind, status: missingFile ? "missing" : status, candidates, needsReview, missingFile, conflict, note });
  }
  const resExt = (internalId: string | null) => (internalId ? [...resInternal.entries()].find(([, v]) => v === internalId)?.[0] ?? `internal:${internalId}` : null);
  const resExtOfInc = (e: string | undefined) => e ?? null;

  // ---- groups
  const groupIds = new Map(state.groups.map((g) => [norm(g.name), g.id]));
  const groupNames = new Map(state.groups.map((g) => [g.id, g.name]));
  const newGroups: { id: string; name: string; create: boolean }[] = [];
  const groupFor = (name: string | null | undefined): string | null => {
    if (!name) return null;
    const k = norm(name);
    let g = groupIds.get(k);
    if (!g) { g = newId(); groupIds.set(k, g); groupNames.set(g, name); newGroups.push({ id: g, name, create: true }); undo.created_children.push(g); }
    return g;
  };

  // ---- step matching
  const claimedStep = new Set<string>();
  const sourceMapped = new Set(state.map.filter((m) => m.type === "step").map((m) => m.internalId));
  const stepInternal = new Map<string, string>(); // ext -> internal
  type Match = { ext: string; step: DocStep; existing: ExStep | null; base: Content | null; view: StepView };
  const matches: Match[] = [];
  const liveSteps = state.steps.filter((s) => !s.archived);
  for (const st of doc.steps) {
    const mapped = mapGet("step", st.id);
    const ex = mapped ? stepById.get(mapped.internalId) : undefined;
    const view: StepView = { ext: st.id, title: st.title, internalId: null, status: "new", changes: [], kept: [], conflicts: [], candidates: [], needsReview: false, incomplete: [] };
    if (mapped && ex && ex.archived) { view.status = "archived"; view.internalId = ex.id; stepInternal.set(st.id, ex.id); claimedStep.add(ex.id); matches.push({ ext: st.id, step: st, existing: null, base: null, view }); view.kept.push("This step is archived here, so the incoming version was not applied. Restore it to bring it back."); continue; }
    if (mapped && ex) { claimedStep.add(ex.id); stepInternal.set(st.id, ex.id); view.internalId = ex.id; matches.push({ ext: st.id, step: st, existing: ex, base: (mapped.snapshot as Content | null) ?? null, view }); continue; }
    matches.push({ ext: st.id, step: st, existing: null, base: null, view });
  }
  // suggestions for steps with no map entry
  for (const m of matches) {
    if (m.existing || m.view.status === "archived") continue;
    const cands: Candidate[] = [];
    for (const s of liveSteps) {
      if (claimedStep.has(s.id)) continue;
      const exact = norm(s.title) === norm(m.step.title);
      const wasImported = sourceMapped.has(s.id);
      if (exact || (doc.unstructured && wasImported && similarity(s.title, m.step.title) >= 0.6)) cands.push({ id: s.id, title: s.title, exact });
    }
    m.view.candidates = cands;
    const pick = choices.match[m.ext];
    if (cands.length && pick === undefined) { m.view.needsReview = true; m.view.status = "review"; }
    else if (pick && pick !== "new" && cands.some((c) => c.id === pick) && !claimedStep.has(pick)) {
      const ex = stepById.get(pick)!;
      claimedStep.add(ex.id); stepInternal.set(m.ext, ex.id); m.existing = ex; m.view.internalId = ex.id;
    }
  }
  const missingFilesFor = (st: DocStep) => st.blocks.filter((b) => b.resourceId && resViews.find((r) => r.ext === b.resourceId)?.missingFile).map((b) => resViews.find((r) => r.ext === b.resourceId)!.title);

  // ---- positions for new steps
  const live = [...liveSteps].sort((a, b) => ((a.sortKey ?? "~") < (b.sortKey ?? "~") ? -1 : 1));
  const keysByGroup = new Map<string | null, string[]>();
  for (const s of live) { const k = s.groupId; keysByGroup.set(k, [...(keysByGroup.get(k) ?? []), s.sortKey ?? "k"]); }
  for (const [, v] of keysByGroup) v.sort();
  let anchorGroup: string | null = null, anchorKey: string | null = null;
  if (dest.mode === "sequence") {
    if (dest.after === "start") { anchorGroup = live[0]?.groupId ?? null; anchorKey = null; }
    else if (dest.after === "end") { const last = live[live.length - 1]; anchorGroup = last?.groupId ?? null; anchorKey = last?.sortKey ?? null; }
    else { const a = stepById.get(dest.after); anchorGroup = a?.groupId ?? null; anchorKey = a?.sortKey ?? null; }
  }
  const placeAfter = (group: string | null, after: string | null): string => {
    const list = keysByGroup.get(group) ?? [];
    const i = after === null ? 0 : list.findIndex((k) => k > after);
    const next = after === null ? (list[0] ?? null) : i < 0 ? null : list[i];
    const key = between(after, next);
    list.push(key); list.sort(); keysByGroup.set(group, list);
    return key;
  };

  // ---- build each step
  const stepViews: StepView[] = [];
  const rpcSteps: RpcStep[] = [];
  const reqs: { step: string; requires: string[] }[] = [];
  const counts = { newSteps: 0, updated: 0, unchanged: 0, kept: 0, conflicts: 0, archived: 0, newResources: rpcRes.filter((r) => r.create).length, revisions: rpcRes.filter((r) => !r.create && r.body !== undefined).length };
  let lastPlacedKey: string | null = anchorKey; let lastPlacedGroup: string | null = anchorGroup;
  const stepIntOf = (ext: string) => stepInternal.get(ext);
  // allocate ids for steps that will be created, so dependencies can point at them
  for (const m of matches) if (!m.existing && m.view.status !== "review" && m.view.status !== "archived") { const id = newId(); stepInternal.set(m.ext, id); m.view.internalId = id; }

  const extOfStep = (internal: string) => [...stepInternal.entries()].find(([, v]) => v === internal)?.[0] ?? `internal:${internal}`;
  for (const m of matches) {
    const { step: st, view } = m;
    if (view.status === "archived") { counts.archived++; stepViews.push(view); continue; }
    if (view.status === "review") { stepViews.push(view); continue; }
    view.incomplete = missingFilesFor(st);
    const inc: Content = {
      title: st.title, group: st.group ?? null, instructions: st.instructions ?? null, optional: !!st.optional, requires: sortedStrings(st.requires),
      blocks: Object.fromEntries(st.blocks.map((b) => [b.id, incBlock(b, resExtOfInc)])), blockOrder: st.blocks.map((b) => b.id),
      checks: Object.fromEntries(st.checks.map((c) => [c.id, incCheck(c)])), checkOrder: st.checks.map((c) => c.id),
    };
    const internal = view.internalId!;
    const resolveRes = (ext: string | null) => (ext && !ext.startsWith("internal:") ? resInternal.get(ext) ?? null : ext ? ext.slice(9) : null);
    const toDocBlock = (b: BlockForm, id?: string): Record<string, unknown> => ({ ...(id ? { id } : {}), type: b.type, text: b.text, payload: b.payload ?? {}, resource_id: resolveRes(b.res), locator: b.loc ? parseLocator(b.loc) : null });
    const toDocCheck = (c: CheckForm, id?: string): Record<string, unknown> => ({ ...(id ? { id } : {}), kind: c.kind, text: c.text, required: c.required, unit: c.unit, min_value: c.min, max_value: c.max });
    const reqInternal = (ext: string[], keep: string[] = []) => [...new Set([...keep, ...ext.map((e) => stepIntOf(e)).filter((x): x is string => !!x)])];

    if (!m.existing) {
      // ---- new step
      const g = groupFor(st.group ?? null);
      const group = st.group ? g : anchorGroup;
      const key = (() => { if (dest.mode !== "sequence") return placeAfter(group, null); const after = group === lastPlacedGroup ? lastPlacedKey : (keysByGroup.get(group)?.slice(-1)[0] ?? null); return placeAfter(group, group === anchorGroup || group === lastPlacedGroup ? after : (keysByGroup.get(group)?.slice(-1)[0] ?? null)); })();
      lastPlacedKey = key; lastPlacedGroup = group;
      const blockIds = st.blocks.map(() => newId()), checkIds = st.checks.map(() => newId());
      rpcSteps.push({ id: internal, create: true, sort_key: key, doc: {
        title: st.title, group_id: group, instructions: st.instructions ?? null, optional: !!st.optional,
        blocks: st.blocks.map((b, i) => toDocBlock(inc.blocks[b.id], blockIds[i])), checks: st.checks.map((c, i) => toDocCheck(inc.checks[c.id], checkIds[i])) } });
      reqs.push({ step: internal, requires: reqInternal(st.requires) });
      map.push({ type: "step", external_id: st.id, internal_id: internal, snapshot: inc, digest: digest(JSON.stringify(inc)) });
      st.blocks.forEach((b, i) => map.push({ type: "block", external_id: b.id, internal_id: blockIds[i], snapshot: inc.blocks[b.id], digest: digest(JSON.stringify(inc.blocks[b.id])) }));
      st.checks.forEach((c, i) => map.push({ type: "check", external_id: c.id, internal_id: checkIds[i], snapshot: inc.checks[c.id], digest: digest(JSON.stringify(inc.checks[c.id])) }));
      undo.created_steps.push(internal); undo.created_children.push(...blockIds, ...checkIds);
      view.status = "new"; view.changes.push("New step");
      counts.newSteps++;
      stepViews.push(view);
      continue;
    }

    // ---- existing step: three-way compare field by field
    const cur = m.existing;
    const blockMapRows = state.map.filter((x) => x.type === "block"), checkMapRows = state.map.filter((x) => x.type === "check");
    const curBlockKey = new Map<string, ExBlock>();   // ext -> current block
    const localBlocks: ExBlock[] = [];
    for (const b of cur.blocks) { const row = blockMapRows.find((x) => x.internalId === b.id); if (row) curBlockKey.set(row.externalId, b); else localBlocks.push(b); }
    const curCheckKey = new Map<string, ExCheck>();
    const localChecks: ExCheck[] = [];
    for (const c of cur.checks) { const row = checkMapRows.find((x) => x.internalId === c.id); if (row) curCheckKey.set(row.externalId, c); else localChecks.push(c); }
    const curContent: Content = {
      title: cur.title, group: cur.group, instructions: cur.instructions, optional: cur.optional, requires: sortedStrings(cur.requires.map((r) => extOfStep(r))),
      blocks: Object.fromEntries([...curBlockKey].map(([k, b]) => [k, { type: b.type, text: b.text, res: resExt(b.resourceId), loc: locForm(b.locator), ...(Object.keys(b.payload ?? {}).length ? { payload: b.payload } : {}) } as BlockForm])),
      blockOrder: [...curBlockKey.keys()],
      checks: Object.fromEntries([...curCheckKey].map(([k, c]) => [k, { text: c.text, required: c.required, kind: c.kind, unit: c.unit, min: c.min, max: c.max } as CheckForm])), checkOrder: [...curCheckKey.keys()],
    };
    const base = m.base;
    const choice: Choice = choices.step[m.ext] ?? "mine";
    type Dec = "same" | "incoming" | "mine" | "conflict";
    const decide = (b: unknown, c: unknown, i: unknown): Dec => same(c, i) ? "same" : base !== null && same(b, c) ? "incoming" : base !== null && same(b, i) ? "mine" : "conflict";
    const take = (d: Dec) => d === "incoming" || (d === "conflict" && choice === "incoming");
    const out = { ...curContent };
    const doc2: Record<string, unknown> = {};
    let changed = false;
    const fieldDecision = (name: string, lbl: string, b: unknown, c: unknown, i: unknown, show: (v: unknown) => string, apply: (v: unknown) => void) => {
      const d = decide(b, c, i);
      if (d === "same") return;
      if (d === "mine") { view.kept.push(`${lbl}: your version kept`); return; }
      if (d === "conflict") view.conflicts.push({ field: name, label: lbl, mine: show(c), incoming: show(i) });
      if (take(d)) { apply(i); changed = true; view.changes.push(`${lbl}: ${show(i)}`); }
    };
    fieldDecision("title", "Title", base?.title, cur.title, inc.title, (v) => String(v), (v) => { out.title = String(v); doc2.title = String(v); });
    fieldDecision("group", "Group", base?.group, cur.group, inc.group, (v) => String(v ?? "none"), (v) => { out.group = (v as string | null); doc2.group_id = groupFor(v as string | null); });
    fieldDecision("instructions", "Description", base?.instructions, cur.instructions, inc.instructions, (v) => String(v ?? "").slice(0, 80), (v) => { out.instructions = v as string | null; doc2.instructions = v; });
    fieldDecision("optional", "Optional", base?.optional, cur.optional, inc.optional, (v) => String(v), (v) => { out.optional = !!v; doc2.optional = !!v; });
    // dependencies
    const dReq = decide(base?.requires, curContent.requires, inc.requires);
    let reqFinal: string[] | null = null;
    if (dReq !== "same" && dReq !== "mine") {
      if (dReq === "conflict") view.conflicts.push({ field: "requires", label: "Waits for", mine: curContent.requires.join(", ") || "nothing", incoming: inc.requires.join(", ") || "nothing" });
      if (take(dReq)) { reqFinal = reqInternal(inc.requires, cur.requires.filter((r) => !stepInternal.has(extOfStep(r)) || extOfStep(r).startsWith("internal:"))); changed = true; view.changes.push(`Waits for: ${inc.requires.join(", ") || "nothing"}`); }
    } else if (dReq === "mine") view.kept.push("Waits for: your version kept");
    // blocks
    const finalBlocks: { id?: string; ext?: string; form: BlockForm; raw?: ExBlock }[] = cur.blocks.map((b) => { const row = blockMapRows.find((x) => x.internalId === b.id); return { id: b.id, ext: row?.externalId, form: row ? curContent.blocks[row.externalId] : { type: b.type, text: b.text, res: resExt(b.resourceId), loc: locForm(b.locator), payload: b.payload }, raw: b }; });
    const missingSrc: string[] = [];
    let blocksChanged = false;
    const newBlockEntries: { ext: string; id: string; form: BlockForm; prevExt: string | null }[] = [];
    st.blocks.forEach((b, i) => {
      const k = b.id, iF = inc.blocks[k], cF = curContent.blocks[k], bF = base?.blocks?.[k];
      const prevExt = i > 0 ? st.blocks[i - 1].id : null;
      if (cF === undefined) {
        const rowExists = blockMapRows.some((x) => x.externalId === k && x.internalId && cur.blocks.every((cb) => cb.id !== x.internalId));
        if (bF === undefined && !rowExists) { const nid = newId(); newBlockEntries.push({ ext: k, id: nid, form: iF, prevExt }); blocksChanged = true; view.changes.push(`New block: ${label(iF)}`); }
        else if (same(bF, iF)) view.kept.push(`Block removed by you stays removed: ${label(bF)}`);
        else { view.conflicts.push({ field: `block:${k}`, label: "Block you removed", mine: "(removed)", incoming: label(iF) }); if (choice === "incoming") { const nid = newId(); newBlockEntries.push({ ext: k, id: nid, form: iF, prevExt }); blocksChanged = true; view.changes.push(`Block restored: ${label(iF)}`); } }
        return;
      }
      const d = decide(bF, cF, iF);
      if (d === "same") return;
      if (d === "mine") { view.kept.push(`Block "${cF.text.slice(0, 40)}": your version kept`); return; }
      if (d === "conflict") view.conflicts.push({ field: `block:${k}`, label: "Block", mine: label(cF), incoming: label(iF) });
      if (take(d)) { const fb = finalBlocks.find((x) => x.ext === k)!; fb.form = iF; blocksChanged = true; view.changes.push(`Block changed: ${label(iF)}`); }
    });
    for (const [k, c] of curBlockKey) if (!(k in inc.blocks)) missingSrc.push(c.text.slice(0, 50));
    if (missingSrc.length) view.kept.push(`Not in the source any more, kept: ${missingSrc.join("; ")}`);
    for (const ne of newBlockEntries) {
      let at = finalBlocks.length;
      if (ne.prevExt) { const p = finalBlocks.findIndex((x) => x.ext === ne.prevExt); at = p >= 0 ? p + 1 : finalBlocks.length; } else at = 0;
      finalBlocks.splice(at, 0, { id: ne.id, ext: ne.ext, form: ne.form });
    }
    // checks
    const finalChecks: { id?: string; ext?: string; form: CheckForm }[] = cur.checks.map((c) => { const row = checkMapRows.find((x) => x.internalId === c.id); return { id: c.id, ext: row?.externalId, form: row ? curContent.checks[row.externalId] : { text: c.text, required: c.required, kind: c.kind, unit: c.unit, min: c.min, max: c.max } }; });
    let checksChanged = false;
    const newChecks: { ext: string; id: string; form: CheckForm }[] = [];
    for (const c of st.checks) {
      const k = c.id, iF = inc.checks[k], cF = curContent.checks[k], bF = base?.checks?.[k];
      if (cF === undefined) { if (bF === undefined) { newChecks.push({ ext: k, id: newId(), form: iF }); checksChanged = true; view.changes.push(`New check: ${iF.text}`); } else if (same(bF, iF)) view.kept.push(`Check removed by you stays removed: ${bF.text}`); else { view.conflicts.push({ field: `check:${k}`, label: "Check you removed", mine: "(removed)", incoming: iF.text }); if (choice === "incoming") { newChecks.push({ ext: k, id: newId(), form: iF }); checksChanged = true; } } continue; }
      const d = decide(bF, cF, iF);
      if (d === "same") continue;
      if (d === "mine") { view.kept.push(`Check "${cF.text.slice(0, 40)}": your version kept`); continue; }
      if (d === "conflict") view.conflicts.push({ field: `check:${k}`, label: "Check", mine: cF.text, incoming: iF.text });
      if (take(d)) { finalChecks.find((x) => x.ext === k)!.form = iF; checksChanged = true; view.changes.push(`Check changed: ${iF.text}`); }
    }
    for (const nc of newChecks) finalChecks.push({ id: nc.id, ext: nc.ext, form: nc.form });
    if (blocksChanged) doc2.blocks = finalBlocks.map((b) => toDocBlock(b.form, b.id));
    if (checksChanged) doc2.checks = finalChecks.map((c) => toDocCheck(c.form, c.id));
    changed = changed || blocksChanged || checksChanged;

    // map rows: refresh what the source said (the "base" for next time)
    const newSnapshot = inc;
    const snapChanged = !same(base, newSnapshot);
    if (snapChanged) {
      map.push({ type: "step", external_id: st.id, internal_id: cur.id, snapshot: newSnapshot, digest: digest(JSON.stringify(newSnapshot)) });
      for (const e of newBlockEntries) map.push({ type: "block", external_id: e.ext, internal_id: e.id, snapshot: e.form, digest: digest(JSON.stringify(e.form)) });
      for (const e of newChecks) map.push({ type: "check", external_id: e.ext, internal_id: e.id, snapshot: e.form, digest: digest(JSON.stringify(e.form)) });
      for (const [k, b] of curBlockKey) if (k in inc.blocks) map.push({ type: "block", external_id: k, internal_id: b.id, snapshot: inc.blocks[k], digest: digest(JSON.stringify(inc.blocks[k])) });
      for (const [k, c] of curCheckKey) if (k in inc.checks) map.push({ type: "check", external_id: k, internal_id: c.id, snapshot: inc.checks[k], digest: digest(JSON.stringify(inc.checks[k])) });
    }
    if (!m.base && m.existing) { // linked by hand: remember the link
      if (!snapChanged) map.push({ type: "step", external_id: st.id, internal_id: cur.id, snapshot: newSnapshot, digest: digest(JSON.stringify(newSnapshot)) });
    }
    const writes = changed || reqFinal !== null || choice === "both" && view.conflicts.length > 0;
    if (changed || reqFinal) {
      rpcSteps.push({ id: cur.id, create: false, expected_revision: cur.revision, doc: doc2 });
      undo.updated_steps.push({ id: cur.id, doc: { title: cur.title, instructions: cur.instructions, group_id: cur.groupId, optional: cur.optional,
        blocks: cur.blocks.map((b) => ({ id: b.id, type: b.type, text: b.text, payload: b.payload, resource_id: b.resourceId, locator: b.locator ? parseLocator(b.locator) : null, quantity: b.quantity ?? null, qty_kind: b.qtyKind ?? "reference", captured_revision: b.captured ?? null })),
        checks: cur.checks.map((c) => ({ id: c.id, kind: c.kind, text: c.text, required: c.required, unit: c.unit, min_value: c.min, max_value: c.max })), requires: cur.requires } });
      if (reqFinal) reqs.push({ step: cur.id, requires: reqFinal });
      undo.created_children.push(...newBlockEntries.map((e) => e.id), ...newChecks.map((e) => e.id));
    }
    if (choice === "both" && view.conflicts.length) {
      // keep both: the incoming version is added as its own step next to yours
      const nid = newId();
      const group = groupFor(st.group ?? null) ?? cur.groupId;
      const key = placeAfter(group, cur.sortKey);
      rpcSteps.push({ id: nid, create: true, sort_key: key, doc: { title: `${st.title} (from source)`.slice(0, 190), group_id: group, instructions: st.instructions ?? null, optional: !!st.optional,
        blocks: st.blocks.map((b) => toDocBlock(inc.blocks[b.id], newId())), checks: st.checks.map((c) => toDocCheck(inc.checks[c.id], newId())) } });
      undo.created_steps.push(nid); counts.newSteps++; view.changes.push("Incoming version added as a separate step");
    }
    void writes;
    view.status = view.conflicts.length && choice === "mine" ? "conflict" : view.conflicts.length ? "conflict" : changed || reqFinal ? "updated" : view.kept.length ? "kept" : "unchanged";
    if (view.conflicts.length) counts.conflicts++;
    else if (view.status === "updated") counts.updated++;
    else if (view.status === "kept") counts.kept++;
    else counts.unchanged++;
    stepViews.push(view);
  }
  void resExtOfInc;
  // ---- anything the project has from this source that the source no longer has: reported, never removed
  const incSteps = new Set(doc.steps.map((s) => s.id));
  const missing: PlanView["missing"] = [];
  for (const r of state.map) {
    if (r.type === "step" && !incSteps.has(r.externalId)) { const s = stepById.get(r.internalId); if (s && !s.archived) missing.push({ kind: "step", title: s.title }); }
    if (r.type === "resource" && !doc.resources.some((x) => x.id === r.externalId)) { const x = resById.get(r.internalId); if (x && !x.archived) missing.push({ kind: "resource", title: x.title }); }
  }
  // ---- gate
  const unresolved = stepViews.filter((s) => s.needsReview).length + resViews.filter((r) => r.needsReview).length;
  const blockers: string[] = [];
  if (unresolved) blockers.push(`${unresolved} match${unresolved === 1 ? "" : "es"} need${unresolved === 1 ? "s" : ""} your decision.`);
  const incompleteSteps = stepViews.filter((s) => s.incomplete.length);
  const missingFiles = resViews.filter((r) => r.missingFile);
  if (missingFiles.length && !choices.allowIncomplete) blockers.push(`${missingFiles.length} file${missingFiles.length === 1 ? " is" : "s are"} missing (${missingFiles.map((r) => r.title).join(", ")}). Add them, or tick "Save as incomplete".`);
  if (incompleteSteps.length && choices.allowIncomplete) warnings.push(`Steps that cannot be completed until their file is added: ${incompleteSteps.map((s) => s.title).join(", ")}.`);
  const hasChanges = rpcSteps.length > 0 || rpcRes.length > 0 || newGroups.length > 0 || map.length > 0;
  const view: PlanView = { sourceUnchanged, steps: stepViews, resources: resViews, missing, groupsNew: newGroups.map((g) => g.name), counts, unresolved, blockers, canApply: blockers.length === 0 && hasChanges, warnings, hasChanges };
  if (dest.mode === "step") return { view, rpc: null };
  if (view.unresolved) return { view, rpc: null };
  const rpc: RpcPlan = {
    groups: newGroups, resources: rpcRes, steps: rpcSteps, requires: reqs,
    map: dedupeMap(map), undo,
    summary: { new_steps: counts.newSteps, updated: counts.updated, unchanged: counts.unchanged, kept: counts.kept, conflicts: counts.conflicts, new_resources: counts.newResources, revisions: counts.revisions },
  };
  return { view, rpc };
}

function dedupeMap(rows: RpcPlan["map"]): RpcPlan["map"] {
  const m = new Map<string, RpcPlan["map"][number]>();
  for (const r of rows) m.set(`${r.type}:${r.external_id}`, r);
  return [...m.values()];
}

// "Add to current step": the incoming blocks and checks are appended to one existing step with fresh ids. Not tracked for reimport.
export function buildAppendPlan(args: { step: ExStep; doc: Doc; files: Record<string, string>; newId: () => string; resources: ExResource[] }): { view: { blocks: number; checks: number; newResources: number; warnings: string[] }; rpc: RpcPlan } {
  const { step, doc, newId } = args;
  const resMap = new Map<string, string>();
  const rpcRes: RpcPlan["resources"] = [];
  const warnings = [...(doc.warnings ?? [])];
  for (const r of doc.resources) {
    const ex = args.resources.find((x) => !x.archived && x.kind === r.kind && norm(x.title) === norm(r.title));
    if (ex) { resMap.set(r.id, ex.id); continue; }
    const id = newId(); resMap.set(r.id, id);
    const body = r.content ?? (r.path ? args.files[r.path] ?? args.files[r.path.split("/").pop() ?? ""] : undefined);
    if ((r.kind === "code" || r.kind === "file") && r.path && body === undefined) warnings.push(`File not provided: ${r.path}`);
    rpcRes.push({ id, create: true, kind: r.kind, title: r.title, ...(r.url ? { url: r.url } : {}), ...(r.path ? { path: r.path } : {}), metadata: {}, ...(body !== undefined ? { body, expected_revision: 0 } : {}) });
  }
  const blocks = doc.steps.flatMap((s) => s.blocks);
  const checks = doc.steps.flatMap((s) => s.checks);
  const cur = [...step.blocks.map((b) => ({ id: b.id, type: b.type, text: b.text, payload: b.payload, resource_id: b.resourceId, locator: b.locator ? parseLocator(b.locator) : null, quantity: b.quantity ?? null, qty_kind: b.qtyKind ?? "reference", captured_revision: b.captured ?? null }))];
  const curChecks = step.checks.map((c) => ({ id: c.id, kind: c.kind, text: c.text, required: c.required, unit: c.unit, min_value: c.min, max_value: c.max }));
  const docOut = {
    blocks: [...cur, ...blocks.map((b) => ({ id: newId(), type: b.type, text: b.text, payload: b.payload ?? {}, resource_id: b.resourceId ? resMap.get(b.resourceId) ?? null : null, locator: b.locator ? parseLocator(b.locator) : null }))],
    checks: [...curChecks, ...checks.map((c) => ({ id: newId(), kind: c.kind ?? "check", text: c.text, required: c.required, unit: c.unit ?? null, min_value: c.min ?? null, max_value: c.max ?? null }))],
  };
  const rpc: RpcPlan = {
    groups: [], resources: rpcRes, steps: [{ id: step.id, create: false, expected_revision: step.revision, doc: docOut }], requires: [], map: [],
    undo: { created_steps: [], created_resources: rpcRes.map((r) => r.id), created_children: [], updated_steps: [{ id: step.id, doc: { blocks: cur, checks: curChecks, requires: step.requires } }] },
    summary: { appended_blocks: blocks.length, appended_checks: checks.length },
  };
  return { view: { blocks: blocks.length, checks: checks.length, newResources: rpcRes.length, warnings }, rpc };
}
