// Boards: freeform idea and inspiration canvases. They live apart from projects (a board can exist on its own) and apart
// from the Library (the Library holds reusable assets, boards hold ideas).

export const BOARDS_SETUP = "Boards need one database update first. Open the pending file supabase/pending/0019_boards.sql, run it once in the Supabase SQL editor, then reload this page.";

export type BoardProject = { id: string; name: string; status: string };
export type BoardRow = {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  updatedAt: string;
  items: number;
  projects: BoardProject[];
  cover: string | null; // signed image address, when the board has a picture on it
};

export type BoardFilter = { q: string; show: "all" | "unassigned" | "linked"; archived: boolean };

/** Search by name, description or linked project name. Unassigned = linked to no project. Archived boards only show on request. */
export function filterBoards<T extends Pick<BoardRow, "name" | "description" | "archived" | "projects">>(rows: T[], f: BoardFilter): T[] {
  const q = f.q.trim().toLowerCase().replace(/\s+/g, " ");
  return rows.filter((b) => {
    if (b.archived !== f.archived) return false;
    if (f.show === "unassigned" && b.projects.length > 0) return false;
    if (f.show === "linked" && b.projects.length === 0) return false;
    if (!q) return true;
    return [b.name, b.description ?? "", ...b.projects.map((p) => p.name)].some((t) => t.toLowerCase().replace(/\s+/g, " ").includes(q));
  });
}

/** Names the projects a board is linked to, for the delete confirmation. */
export function affectedText(projects: { name: string }[]): string {
  if (projects.length === 0) return "It is not linked to any project.";
  return `It is linked to ${projects.length} project${projects.length === 1 ? "" : "s"}: ${projects.map((p) => p.name).join(", ")}. The project${projects.length === 1 ? "" : "s"} will stay; only the board and what is on it are deleted.`;
}
