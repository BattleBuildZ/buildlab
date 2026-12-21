import { notFound } from "next/navigation";
import InventoryView from "@/components/electronics/views/InventoryView";
import { elecLinks } from "@/lib/elec-links";
import { UUID } from "@/lib/server/build-data";

export const metadata = { title: "Component inventory" };

// The inventory, stock movements and archives. Stock is never copied into a project.
export default async function Inventory({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <InventoryView sp={await searchParams} links={elecLinks(id)} />;
}
