import { notFound } from "next/navigation";
import InventoryView from "@/components/electronics/views/InventoryView";
import { v2ElecLinks } from "@/lib/elec-links";
import { UUID } from "@/lib/server/v2-data";

export const metadata = { title: "Component inventory" };

// The same inventory, stock movements and archives as classic BuildLab. Stock is never copied into a project.
export default async function Inventory({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <InventoryView sp={await searchParams} links={v2ElecLinks(id)} />;
}
