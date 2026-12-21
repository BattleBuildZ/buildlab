import Bridge from "@/components/v2/Bridge";

export const metadata = { title: "Components" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Bridge tab="components" projectId={id} />;
}
