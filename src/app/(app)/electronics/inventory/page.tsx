import type { Metadata } from "next";
import InventoryView from "@/components/electronics/views/InventoryView";
import { CLASSIC_ELEC_LINKS } from "@/lib/elec-links";

export const metadata: Metadata = { title: "Component Inventory" };

export default async function InventoryPage({ searchParams }: PageProps<"/electronics/inventory">) {
  return <InventoryView sp={await searchParams} links={CLASSIC_ELEC_LINKS} />;
}
