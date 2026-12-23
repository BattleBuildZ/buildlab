import Link from "next/link";
import { notFound } from "next/navigation";
import BoardActions from "@/components/buildlab/BoardActions";
import BoardEditor from "@/components/buildlab/board/BoardEditor";
import BoardLinks from "@/components/buildlab/BoardLinks";
import { BOARDS_SETUP } from "@/lib/boards";
import { loadBoard, loadCanvas, loadLinkableProjects } from "@/lib/server/boards-data";
import { UUID } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Board" };

export default async function BoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const r = await loadBoard(supabase, id);
  if (r.missing) return <div className="card stack" role="status"><strong>One database update is needed first</strong><p className="hint">{BOARDS_SETUP}</p></div>;
  if (!r.board) notFound();
  const b = r.board;
  const [projects, canvas] = await Promise.all([loadLinkableProjects(supabase), loadCanvas(supabase, id)]);
  const linkedIds = new Set(b.projects.map((p) => p.id));
  return (
    <div className="stack">
      <p className="hint"><Link href="/boards">Boards</Link> › {b.name}</p>
      <div className="bl-head">
        <div><h1>{b.name}{b.archived ? " (archived)" : ""}</h1>{b.description && <p className="hint">{b.description}</p>}</div>
        <BoardActions board={b} afterDelete="/boards" size="md" />
      </div>
      <BoardEditor key={b.id} boardId={b.id} initial={canvas} />
      <BoardLinks boardId={b.id} linked={b.projects} others={projects.filter((p) => !linkedIds.has(p.id))} activeCount={projects.filter((p) => p.status === "in_progress").length} />
    </div>
  );
}
