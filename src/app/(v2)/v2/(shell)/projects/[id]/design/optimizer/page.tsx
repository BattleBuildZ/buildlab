import { notFound } from "next/navigation";
import OptimizerView from "@/components/optimizer/OptimizerView";
import { UUID } from "@/lib/server/v2-data";

export const metadata = { title: "Cut optimizer" };

// The existing optimizer, opened from the cut list. It reads the same cut list rows; parts are never edited here.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <OptimizerView id={id} backHref={`/v2/projects/${id}/design`} cutListHref={`/v2/projects/${id}/design`} />;
}
