"use server";

import { z } from "zod";
import { cleanItem } from "@/lib/board-sanitize";
import { normalizeUrl, parseYouTubeId, type Item, type View } from "@/lib/board-model";
import { BOARDS_SETUP } from "@/lib/boards";
import type { ActionResult } from "@/lib/result";
import { isMissing } from "@/lib/server/db";
import { fetchPreview, fetchYouTubeTitle, type Preview } from "@/lib/server/link-preview";
import { createClient } from "@/lib/supabase/server";

const BUCKET = "project-files";
const uuid = z.string().uuid("Unknown board.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
type Pg = { code?: string; message?: string } | null;
const pgFail = (e: NonNullable<Pg>) => fail(isMissing(e) || e.code === "PGRST202" || e.code === "42883" ? BOARDS_SETUP : e.message ?? "The change was not saved.");

const viewSchema = z.object({ x: z.number().finite().min(-1e7).max(1e7), y: z.number().finite().min(-1e7).max(1e7), zoom: z.number().finite().min(0.05).max(5) });

// Autosave. Sends only what changed since the last save. All of it is saved or none of it, and every item is checked first.
export async function saveBoard(boardId: string, input: { items: unknown[]; deleted: string[]; view?: View | null }): Promise<ActionResult<{ saved: number }>> {
  if (!uuid.safeParse(boardId).success) return fail("Unknown board.");
  const del = z.array(z.string().uuid()).max(2000).safeParse(input.deleted ?? []);
  const view = input.view ? viewSchema.safeParse(input.view) : null;
  if (!del.success || (view && !view.success)) return fail("That change could not be saved.");
  if (!Array.isArray(input.items) || input.items.length > 500) return fail("Too many changes at once. Wait a moment and try again.");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("You are signed out. Sign in again; nothing on the board was lost.");
  const items: Item[] = [];
  for (const raw of input.items) {
    const c = cleanItem(raw, auth.user.id);
    if (!c.ok) return fail(c.error);
    items.push(c.item);
  }
  const r = await supabase.rpc("board_save", {
    p_board: boardId,
    p_items: items.map((i) => ({ id: i.id, kind: i.kind, x: i.x, y: i.y, w: i.w, h: i.h, z: i.z, parent_id: i.parentId ?? "", data: i.data })),
    p_delete: del.data,
    p_viewport: view && view.success ? view.data : null,
  });
  if (r.error) return pgFail(r.error);
  return { ok: true, data: { saved: items.length } };
}

// Short-lived (1 hour) private addresses for the pictures and files on a board. Only files that really are on this board.
export async function boardFileUrls(boardId: string, paths: string[]): Promise<ActionResult<Record<string, string>>> {
  if (!uuid.safeParse(boardId).success) return fail("Unknown board.");
  const list = [...new Set(paths)].filter((p) => typeof p === "string" && p.length > 0).slice(0, 300);
  if (!list.length) return { ok: true, data: {} };
  const supabase = await createClient();
  const own = await supabase.from("board_items").select("data").eq("board_id", boardId).in("kind", ["image", "file"]);
  if (own.error) return pgFail(own.error);
  const allowed = new Set((own.data ?? []).map((r) => (r.data as { path?: string }).path).filter(Boolean) as string[]);
  const ok = list.filter((p) => allowed.has(p));
  if (!ok.length) return { ok: true, data: {} };
  const s = await supabase.storage.from(BUCKET).createSignedUrls(ok, 3600);
  if (s.error) return fail("Could not load the pictures. Try again.");
  const out: Record<string, string> = {};
  for (const x of s.data ?? []) if (x.path && x.signedUrl) out[x.path] = x.signedUrl;
  return { ok: true, data: out };
}

// A download or "open in Bambu Studio" link for one file (10 minutes).
export async function boardFileLink(boardId: string, path: string, filename: string): Promise<ActionResult<{ url: string }>> {
  if (!uuid.safeParse(boardId).success || typeof path !== "string") return fail("Unknown file.");
  const supabase = await createClient();
  const own = await supabase.from("board_items").select("id").eq("board_id", boardId).in("kind", ["image", "file"]).eq("data->>path", path).limit(1);
  if (own.error) return pgFail(own.error);
  if (!(own.data ?? []).length) return fail("That file is no longer on this board.");
  const s = await supabase.storage.from(BUCKET).createSignedUrl(path, 600, { download: filename.slice(0, 200) || true });
  if (s.error || !s.data?.signedUrl) return fail("Could not open that file. Try again.");
  return { ok: true, data: { url: s.data.signedUrl } };
}

// Title, picture and description for a link. Best effort: a site that cannot be read never stops the link from being added.
export async function linkPreview(input: string): Promise<ActionResult<Preview & { url: string }>> {
  const url = normalizeUrl(String(input ?? ""));
  if (!url) return fail("Enter a web address, like example.com/page.");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("You are signed out. Sign in again.");
  const r = await fetchPreview(url);
  if (!r.ok) return fail(r.error);
  return { ok: true, data: { ...r.preview, url } };
}

export async function youTubeInfo(input: string): Promise<ActionResult<{ url: string; videoId: string; title: string | null }>> {
  const id = parseYouTubeId(String(input ?? ""));
  const url = normalizeUrl(String(input ?? ""));
  if (!id || !url) return fail("That is not a YouTube link. Paste the address of a YouTube video.");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("You are signed out. Sign in again.");
  return { ok: true, data: { url, videoId: id, title: await fetchYouTubeTitle(id) } };
}
