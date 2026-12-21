import { notFound } from "next/navigation";
import ComponentView from "@/components/electronics/views/ComponentView";
import { CLASSIC_ELEC_LINKS } from "@/lib/elec-links";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: PageProps<"/electronics/inventory/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) return { title: "Component" };
  const supabase = await createClient();
  const { data } = await supabase.from("electronic_components").select("name").eq("id", id).maybeSingle();
  return { title: data?.name ?? "Component" };
}

export default async function ComponentPage({ params }: PageProps<"/electronics/inventory/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  return <ComponentView id={id} links={CLASSIC_ELEC_LINKS} />;
}
