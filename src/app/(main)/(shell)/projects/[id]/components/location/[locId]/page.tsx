import { notFound } from "next/navigation";
import LocationView from "@/components/electronics/views/LocationView";
import { elecLinks } from "@/lib/elec-links";
import { UUID } from "@/lib/server/build-data";

export const metadata = { title: "Storage location" };

export default async function Location({ params }: { params: Promise<{ id: string; locId: string }> }) {
  const { id, locId } = await params;
  if (!UUID.test(id) || !UUID.test(locId)) notFound();
  return <LocationView id={locId} links={elecLinks(id)} />;
}
