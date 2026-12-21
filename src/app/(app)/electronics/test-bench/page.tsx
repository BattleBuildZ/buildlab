import type { Metadata } from "next";
import BenchView from "@/components/testing/views/BenchView";
import { CLASSIC_TEST_LINKS } from "@/lib/testing-links";

export const metadata: Metadata = { title: "Test Bench" };

export default async function Page({ searchParams }: PageProps<"/electronics/test-bench">) {
  const sp = await searchParams;
  return <BenchView showArchived={sp.archived === "1"} links={CLASSIC_TEST_LINKS} />;
}
