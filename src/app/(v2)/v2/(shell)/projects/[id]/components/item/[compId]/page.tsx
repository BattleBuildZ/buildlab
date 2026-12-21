import { notFound } from "next/navigation";
import ComponentView from "@/components/electronics/views/ComponentView";
import { v2ElecLinks } from "@/lib/elec-links";
import { UUID } from "@/lib/server/v2-data";

export const metadata = { title: "Component" };

export default async function Item({ params }: { params: Promise<{ id: string; compId: string }> }) {
  const { id, compId } = await params;
  if (!UUID.test(id) || !UUID.test(compId)) notFound();
  return <ComponentView id={compId} links={v2ElecLinks(id)} />;
}
