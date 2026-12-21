import { notFound } from "next/navigation";
import RunView from "@/components/testing/views/RunView";
import { CLASSIC_TEST_LINKS } from "@/lib/testing-links";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata() {
  return { title: "Test run" };
}

export default async function RunPage({ params }: PageProps<"/electronics/history/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  return <RunView id={id} links={CLASSIC_TEST_LINKS} />;
}
