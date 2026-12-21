import { v2ElecLinks, CLASSIC_ELEC_LINKS } from "@/lib/elec-links";

// Where a printed QR label sends you. The label address (/q/<token>) never changes. Inside 2.0 the item or location opens in the
// Components tab of a project (the inventory itself is not per project, the tab only gives the page its place and links);
// without 2.0, or without any project, it opens the Classic page it always opened.
export type ScanKind = "item" | "location";

export function scanDestination(kind: ScanKind, id: string, projectId: string | null, v2: boolean): string {
  const links = v2 && projectId ? v2ElecLinks(projectId) : CLASSIC_ELEC_LINKS;
  return `${kind === "item" ? links.item : links.location}/${id}`;
}

// Which project the page opens under: the one that most recently used the part (or any part in the location), otherwise the one
// worked on most recently. `used` and `recent` are already ordered newest first.
export function pickProject(used: readonly string[], recent: readonly string[]): string | null {
  return used[0] ?? recent[0] ?? null;
}
