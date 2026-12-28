import IdeaComposer from "@/components/buildlab/IdeaComposer";
import SetupNotice from "@/components/buildlab/SetupNotice";
import { aiFlag } from "@/lib/ai/providers";
import { listProjects } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New project" };

export default async function NewProjectPage() {
  const projects = await listProjects(await createClient());
  if ("setup" in projects) return <SetupNotice />;
  return <IdeaComposer activeNames={projects.filter((p) => p.status === "in_progress").map((p) => p.name)} ai={aiFlag()} />;
}
