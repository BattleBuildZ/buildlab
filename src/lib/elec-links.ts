import { CLASSIC_TEST_LINKS, v2TestLinks, type TestLinks } from "@/lib/testing-links";

// Where the shared inventory views send you. Classic keeps its addresses; the 2.0 Components tab uses its own.
// `list` is the inventory list, `item` and `location` are bases (`${item}/${id}`), `test` is where tests and history live.
export type ElecLinks = { list: string; item: string; location: string; test: TestLinks; embedded: boolean };

export const CLASSIC_ELEC_LINKS: ElecLinks = { list: "/electronics/inventory", item: "/electronics/inventory", location: "/electronics/locations", test: CLASSIC_TEST_LINKS, embedded: false };

export function v2ElecLinks(projectId: string): ElecLinks {
  const base = `/v2/projects/${projectId}/components`;
  return { list: `${base}/inventory`, item: `${base}/item`, location: `${base}/location`, test: v2TestLinks(projectId), embedded: true };
}
