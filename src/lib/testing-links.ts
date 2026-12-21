// Where the shared Test Bench / Test History views send you. Classic keeps its own addresses; the 2.0 Testing tab uses its own.
// Every address is a base: a procedure is `${bench}/${id}`, a run is `${history}/${id}`, a component is `${component}/${id}`.
export type TestLinks = { bench: string; history: string; component: string; embedded: boolean };

export const CLASSIC_TEST_LINKS: TestLinks = { bench: "/electronics/test-bench", history: "/electronics/history", component: "/electronics/inventory", embedded: false };

export function v2TestLinks(projectId: string): TestLinks {
  const base = `/v2/projects/${projectId}`;
  return { bench: `${base}/testing`, history: `${base}/testing/history`, component: `${base}/components/item`, embedded: true };
}
