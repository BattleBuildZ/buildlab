import { testLinks, type TestLinks } from "@/lib/testing-links";

// Where the inventory views send you, inside one project's Components tab.
// `list` is the inventory list, `item` and `location` are bases (`${item}/${id}`), `test` is where tests and history live.
export type ElecLinks = { list: string; item: string; location: string; test: TestLinks };

export function elecLinks(projectId: string): ElecLinks {
  const base = `/projects/${projectId}/components`;
  return { list: `${base}/inventory`, item: `${base}/item`, location: `${base}/location`, test: testLinks(projectId) };
}
