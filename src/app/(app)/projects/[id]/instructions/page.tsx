import { notFound } from "next/navigation";
import InstructionsView from "@/components/project/InstructionsView";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Build instructions" };

export default async function InstructionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  return <InstructionsView id={id} backHref={`/projects/${id}/workbench`} backLabel="← Back to the workbench" />;
}
