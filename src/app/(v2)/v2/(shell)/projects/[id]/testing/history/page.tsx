import { notFound } from "next/navigation";
import HistoryView from "@/components/testing/views/HistoryView";
import { UUID } from "@/lib/server/v2-data";
import { v2TestLinks } from "@/lib/testing-links";

export const metadata = { title: "Test history" };

// Read-only. Runs cannot be edited or deleted, here or in classic BuildLab.
export default async function History({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <HistoryView sp={await searchParams} links={v2TestLinks(id)} />;
}
