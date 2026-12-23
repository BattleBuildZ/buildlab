import BoardsView from "@/components/buildlab/BoardsView";
import { BOARDS_SETUP } from "@/lib/boards";
import { loadBoards } from "@/lib/server/boards-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Boards" };

export default async function Boards() {
  const data = await loadBoards(await createClient());
  if (data.missing) {
    return (
      <div className="stack">
        <div className="bl-head"><div><h1>Boards</h1></div></div>
        <div className="card stack" role="status"><strong>One database update is needed first</strong><p className="hint">{BOARDS_SETUP}</p></div>
      </div>
    );
  }
  return <BoardsView boards={data.boards} />;
}
