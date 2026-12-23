import type { Item, View } from "@/lib/board-model";
import type { BoardProject, BoardRow } from "@/lib/boards";
import { isMissing } from "@/lib/server/db";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
type LinkRow = { project_id: string; projects: { id: string; name: string; status: string; deleted_at: string | null } | null };
type BoardDb = { id: string; name: string; description: string | null; archived_at: string | null; updated_at: string; board_items: { count: number }[]; board_projects: LinkRow[] };

export type BoardsData = { missing: true } | { missing: false; boards: BoardRow[] };

const COLS = "id,name,description,archived_at,updated_at,board_items(count),board_projects(project_id,projects(id,name,status,deleted_at))";

// A deleted project simply drops out of the list: the link row goes with it and the board stays.
const linked = (links: LinkRow[]): BoardProject[] => links.flatMap((l) => (l.projects && !l.projects.deleted_at ? [{ id: l.projects.id, name: l.projects.name, status: l.projects.status }] : []));

function toRow(b: BoardDb, cover: string | null): BoardRow {
  return { id: b.id, name: b.name, description: b.description, archived: !!b.archived_at, updatedAt: b.updated_at, items: b.board_items?.[0]?.count ?? 0, projects: linked(b.board_projects ?? []), cover };
}

export async function loadBoards(supabase: Db, onlyProject?: string): Promise<BoardsData> {
  let q = supabase.from("boards").select(COLS).order("updated_at", { ascending: false });
  if (onlyProject) {
    const ids = await supabase.from("board_projects").select("board_id").eq("project_id", onlyProject);
    if (ids.error) { if (isMissing(ids.error)) return { missing: true }; throw new Error(ids.error.message); }
    const list = (ids.data ?? []).map((r) => r.board_id);
    if (!list.length) return { missing: false, boards: [] };
    q = q.in("id", list);
  }
  const r = await q;
  if (r.error) { if (isMissing(r.error)) return { missing: true }; throw new Error(r.error.message); }
  const rows = r.data as unknown as BoardDb[];
  const covers = await loadCovers(supabase, rows.map((b) => b.id));
  return { missing: false, boards: rows.map((b) => toRow(b, covers.get(b.id) ?? null)) };
}

// The first picture on each board is its cover.
async function loadCovers(supabase: Db, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const im = await supabase.from("board_items").select("board_id,data->>path").in("board_id", ids).eq("kind", "image").order("created_at", { ascending: true }).limit(500);
  if (im.error) return out;
  const first = new Map<string, string>();
  for (const x of (im.data ?? []) as unknown as { board_id: string; path: string | null }[]) if (x.path && !first.has(x.board_id)) first.set(x.board_id, x.path);
  const paths = [...new Set(first.values())];
  if (!paths.length) return out;
  const s = await supabase.storage.from("project-files").createSignedUrls(paths, 3600);
  const byPath = new Map((s.data ?? []).filter((x) => x.path && x.signedUrl).map((x) => [x.path as string, x.signedUrl]));
  for (const [b, p] of first) { const u = byPath.get(p); if (u) out.set(b, u); }
  return out;
}

export type CanvasData = { items: Item[]; view: View | null; urls: Record<string, string> };
/** Everything the editor opens with: the items, where the canvas was left, and private picture addresses. */
export async function loadCanvas(supabase: Db, boardId: string): Promise<CanvasData> {
  const [it, bd] = await Promise.all([
    supabase.from("board_items").select("id,kind,x,y,w,h,z,parent_id,data").eq("board_id", boardId).order("z"),
    supabase.from("boards").select("viewport").eq("id", boardId).maybeSingle(),
  ]);
  if (it.error) throw new Error(it.error.message);
  const items: Item[] = (it.data ?? []).map((r) => ({ id: r.id, kind: r.kind as Item["kind"], x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h), z: r.z, parentId: r.parent_id, data: (r.data ?? {}) as Record<string, unknown> }));
  const v = bd.data?.viewport as Partial<View> | null | undefined;
  const view = v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.zoom) && (v.zoom as number) > 0 && items.length ? (v as View) : null;
  const paths = [...new Set(items.filter((i) => i.kind === "image" || i.kind === "file").map((i) => (i.data as { path?: string }).path).filter((p): p is string => !!p))];
  const urls: Record<string, string> = {};
  if (paths.length) {
    const s = await supabase.storage.from("project-files").createSignedUrls(paths, 3600);
    for (const x of s.data ?? []) if (x.path && x.signedUrl) urls[x.path] = x.signedUrl;
  }
  return { items, view, urls };
}

export async function loadBoard(supabase: Db, id: string): Promise<{ missing: true } | { missing: false; board: BoardRow | null }> {
  const r = await supabase.from("boards").select(COLS).eq("id", id).maybeSingle();
  if (r.error) { if (isMissing(r.error)) return { missing: true }; throw new Error(r.error.message); }
  return { missing: false, board: r.data ? toRow(r.data as unknown as BoardDb, null) : null };
}

/** Projects a board could be linked to: everything not deleted or archived. */
export async function loadLinkableProjects(supabase: Db): Promise<BoardProject[]> {
  const r = await supabase.from("projects").select("id,name,status").is("deleted_at", null).neq("status", "archived").order("name");
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []).map((p) => ({ id: p.id, name: p.name, status: p.status }));
}
