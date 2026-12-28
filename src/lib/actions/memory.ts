"use server";

import { z } from "zod";
import { MEMORY_MAX, MEMORY_SETUP, memoryItemSchema, memoryKey, memoryRow } from "@/lib/ai/memory";
import type { MemoryRow } from "@/lib/ai/ui-types";
import type { ActionResult } from "@/lib/result";
import { UUID, rpcMessage } from "@/lib/server/build-data";
import { isMissing } from "@/lib/server/db";
import { createClient } from "@/lib/supabase/server";

// Project memory you write yourself. Everything is checked here again, whatever the screen sent, and the database enforces who can see what.
// Items are never deleted: "remove" puts one away (archived_at), so the Assistant stops using it but nothing is lost.
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const uuid = z.string().uuid();
const COLS = "id,kind,title,detail,value_mm,source,created_at";
type Raw = { id: string; kind: string; title: string; detail: string | null; value_mm: number | string | null; source: string; created_at: string };
const toRow = (x: Raw): MemoryRow => ({ id: x.id, kind: x.kind as MemoryRow["kind"], title: x.title, detail: x.detail, mm: x.value_mm === null ? null : Number(x.value_mm), source: x.source as MemoryRow["source"], createdAt: x.created_at });
const dbFail = (e: { code?: string; message?: string; details?: string | null } | null) => (e && isMissing(e) ? MEMORY_SETUP : rpcMessage(e).message);

export async function listMemory(projectId: string): Promise<ActionResult<MemoryRow[]>> {
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const r = await (await createClient()).from("project_memory").select(COLS).eq("project_id", projectId).is("archived_at", null).order("created_at").limit(MEMORY_MAX + 20);
  if (r.error) return fail(dbFail(r.error));
  return { ok: true, data: (r.data ?? []).map((x) => toRow(x as Raw)) };
}

export async function addMemory(projectId: string, input: unknown): Promise<ActionResult<MemoryRow>> {
  if (!UUID.test(projectId)) return fail("Unknown project.");
  const p = memoryItemSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the item and try again.");
  const supabase = await createClient();
  const ex = await supabase.from("project_memory").select("kind,title").eq("project_id", projectId).is("archived_at", null).limit(MEMORY_MAX + 20);
  if (ex.error) return fail(dbFail(ex.error));
  if ((ex.data ?? []).length >= MEMORY_MAX) return fail(`Project memory holds up to ${MEMORY_MAX} items. Remove some you no longer need first.`);
  if ((ex.data ?? []).some((x) => memoryKey(x) === memoryKey(p.data))) return fail("That is already in this project's memory.");
  const ins = await supabase.from("project_memory").insert({ project_id: projectId, ...memoryRow(p.data), source: "manual" }).select(COLS);
  if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? dbFail(ins.error) : "The item was not saved.");
  return { ok: true, data: toRow(ins.data![0] as Raw) };
}

// The kind of an item cannot change; its words and its size can.
export async function updateMemory(id: string, input: unknown): Promise<ActionResult<MemoryRow>> {
  if (!uuid.safeParse(id).success) return fail("Unknown item.");
  const supabase = await createClient();
  const cur = await supabase.from("project_memory").select("kind,project_id").eq("id", id).is("archived_at", null).maybeSingle();
  if (cur.error) return fail(dbFail(cur.error));
  if (!cur.data) return fail("That item no longer exists.");
  const body = typeof input === "object" && input !== null ? { ...(input as Record<string, unknown>), kind: cur.data.kind } : input;
  const p = memoryItemSchema.safeParse(body); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the item and try again.");
  const dup = await supabase.from("project_memory").select("id,kind,title").eq("project_id", cur.data.project_id).is("archived_at", null).neq("id", id).limit(MEMORY_MAX + 20);
  if (dup.error) return fail(dbFail(dup.error));
  if ((dup.data ?? []).some((x) => memoryKey(x) === memoryKey(p.data))) return fail("That is already in this project's memory.");
  const { kind: _kind, ...cols } = memoryRow(p.data); void _kind;
  const up = await supabase.from("project_memory").update(cols).eq("id", id).is("archived_at", null).select(COLS);
  if (up.error || (up.data ?? []).length !== 1) return fail(up.error ? dbFail(up.error) : "The item was not saved.");
  return { ok: true, data: toRow(up.data![0] as Raw) };
}

export async function removeMemory(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return fail("Unknown item.");
  const r = await (await createClient()).from("project_memory").update({ archived_at: new Date().toISOString() }).eq("id", id).is("archived_at", null).select("id");
  if (r.error) return fail(dbFail(r.error));
  if ((r.data ?? []).length !== 1) return fail("That item no longer exists.");
  return { ok: true };
}
