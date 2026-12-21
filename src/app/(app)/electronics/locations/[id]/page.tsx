import { notFound } from "next/navigation";
import LocationView from "@/components/electronics/views/LocationView";
import { CLASSIC_ELEC_LINKS } from "@/lib/elec-links";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LocationPage({ params }: PageProps<"/electronics/locations/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  return <LocationView id={id} links={CLASSIC_ELEC_LINKS} />;
}
