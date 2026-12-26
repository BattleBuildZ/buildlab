// Where the Test Bench / Test History views send you, inside one project's Build > Testing.
// Every address is a base: a procedure is `${bench}/${id}`, a run is `${history}/${id}`, a component is `${component}/${id}`.
export type TestLinks = { bench: string; history: string; component: string };

export function testLinks(projectId: string): TestLinks {
  const base = `/projects/${projectId}`;
  return { bench: `${base}/build/testing`, history: `${base}/build/testing/history`, component: `${base}/components/item` };
}
