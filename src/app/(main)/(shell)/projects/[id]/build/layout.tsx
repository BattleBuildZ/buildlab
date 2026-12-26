import BuildTabs from "@/components/buildlab/BuildTabs";
import { UUID, isSetup, loadBuild } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

// Build holds the step instructions, the tests and the troubleshooting notes for one project.
export default async function BuildLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return <>{children}</>;
  const b = await loadBuild(await createClient(), id);
  const testing = !!b && !isSetup(b) && b.project.features.includes("testing");
  return (
    <div className="stack">
      <BuildTabs projectId={id} testing={testing} />
      {children}
    </div>
  );
}
