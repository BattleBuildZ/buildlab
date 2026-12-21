import { notFound } from "next/navigation";
import OptimizerView from "@/components/optimizer/OptimizerView";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const metadata = { title: "Cut list optimizer" };

export default async function OptimizerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  return <OptimizerView id={id} />;
}
