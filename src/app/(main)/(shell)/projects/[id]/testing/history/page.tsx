import { notFound } from "next/navigation";
import HistoryView from "@/components/testing/views/HistoryView";
import { UUID } from "@/lib/server/build-data";
import { testLinks } from "@/lib/testing-links";

export const metadata = { title: "Test history" };

// Read-only. Runs cannot be edited or deleted.
export default async function History({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <HistoryView sp={await searchParams} links={testLinks(id)} />;
}
