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
  return { missing: false, boards: (r.data as unknown as BoardDb[]).map((b) => toRow(b, null)) };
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
