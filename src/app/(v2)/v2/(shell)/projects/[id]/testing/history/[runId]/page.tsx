import { notFound } from "next/navigation";
import RunView from "@/components/testing/views/RunView";
import { UUID } from "@/lib/server/v2-data";
import { v2TestLinks } from "@/lib/testing-links";

export const metadata = { title: "Test run" };

export default async function Run({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  if (!UUID.test(id) || !UUID.test(runId)) notFound();
  return <RunView id={runId} links={v2TestLinks(id)} />;
}
