import { notFound } from "next/navigation";
import CutSheetView from "@/components/project/CutSheetView";
import { UUID } from "@/lib/server/build-data";

export const metadata = { title: "Cut sheet" };

// The cut list's Print action: the printable cut sheet, reached from the Design tab.
export default async function CutSheet({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const { id } = await params;
  const { view } = await searchParams;
  if (!UUID.test(id)) notFound();
  return <CutSheetView id={id} view={view} selfHref={`/projects/${id}/design/cut-sheet`} backHref={`/projects/${id}/design`} backLabel="← Back to Design" />;
}
