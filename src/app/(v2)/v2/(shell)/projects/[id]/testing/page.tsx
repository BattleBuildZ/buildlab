import { notFound } from "next/navigation";
import BenchView from "@/components/testing/views/BenchView";
import { UUID } from "@/lib/server/v2-data";
import { v2TestLinks } from "@/lib/testing-links";

export const metadata = { title: "Testing" };

// Testing owns the test procedures and their runs: the same Test Bench, with the same versions, required checks and range rules, as classic BuildLab.
export default async function Testing({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  return <BenchView showArchived={sp.archived === "1"} links={v2TestLinks(id)} />;
}
