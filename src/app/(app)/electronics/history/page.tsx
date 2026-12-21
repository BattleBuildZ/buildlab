import type { Metadata } from "next";
import HistoryView from "@/components/testing/views/HistoryView";
import { CLASSIC_TEST_LINKS } from "@/lib/testing-links";

export const metadata: Metadata = { title: "Test History" };

export default async function Page({ searchParams }: PageProps<"/electronics/history">) {
  return <HistoryView sp={await searchParams} links={CLASSIC_TEST_LINKS} />;
}
