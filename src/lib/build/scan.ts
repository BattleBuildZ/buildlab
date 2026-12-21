export type ScanKind = "item" | "location";

// Where a printed QR label sends you: the item or location page in the Components tab of a project. The inventory itself is not per
// project; the tab only gives the page its place and its links. With no project at all, the scan opens the project list.
export function scanDestination(kind: ScanKind, id: string, projectId: string | null): string {
  return projectId ? `/projects/${projectId}/components/${kind}/${id}` : "/projects";
}

// Which project the page opens under: the one that most recently used the part (or any part in the location), otherwise the one
// worked on most recently. `used` and `recent` are already ordered newest first.
export function pickProject(used: readonly string[], recent: readonly string[]): string | null {
  return used[0] ?? recent[0] ?? null;
}
