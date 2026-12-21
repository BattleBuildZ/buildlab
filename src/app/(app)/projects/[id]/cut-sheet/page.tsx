import { notFound } from "next/navigation";
import CutSheetView from "@/components/project/CutSheetView";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Cut sheet" };

export default async function CutSheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const { id } = await params;
  const { view } = await searchParams;
  if (!uuid.test(id)) notFound();
  return <CutSheetView id={id} view={view} selfHref={`/projects/${id}/cut-sheet`} backHref={`/projects/${id}/workbench`} backLabel="← Back to the workbench" />;
}
