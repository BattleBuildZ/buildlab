"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ErrorLine, useRun } from "@/components/project/ui";
import { createBoard } from "@/lib/actions/boards";
import { filterBoards, type BoardRow } from "@/lib/boards";
import BoardActions from "./BoardActions";
import { Icon } from "./icons";

const TINTS = ["#ffdfa5", "#dcd6ff", "#c8e6ff", "#fbd3bc", "#f3d4ed", "#c9ecdd", "#fbe7ae"];
export const tintFor = (id: string) => TINTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];

export function BoardTile({ b, actions }: { b: BoardRow; actions?: boolean }) {
  return (
    <article className="bl-ptile bl-board" data-testid="board-tile">
      <Link href={`/boards/${b.id}`} className="bl-board-cover" style={{ background: tintFor(b.id) }} aria-label={`Open board ${b.name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {b.cover ? <img src={b.cover} alt="" /> : <Icon name="board" size={34} />}
      </Link>
      <h3><Link href={`/boards/${b.id}`} className="card-link bl-tile-link">{b.name}</Link></h3>
      {b.description && <p className="hint bl-clamp">{b.description}</p>}
      <p className="hint">{b.items} item{b.items === 1 ? "" : "s"} · {b.projects.length === 0 ? "Not linked to a project" : `Linked to ${b.projects.map((p) => p.name).join(", ")}`}</p>
      {actions && <BoardActions board={b} />}
    </article>
  );
}

export default function BoardsView({ boards }: { boards: BoardRow[] }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "unassigned" | "linked">("all");
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState("");
  const shown = useMemo(() => filterBoards(boards, { q, show, archived }), [boards, q, show, archived]);
  const hiddenCount = boards.filter((b) => b.archived).length;
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Boards</h1><p className="hint">Ideas and inspiration. A board can stand alone or be linked to any number of projects. Boards are always editable, whatever state a project is in.</p></div></div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); run(() => createBoard({ name }), (d) => { setName(""); if (d) router.push(`/boards/${d.id}`); }); }}>
        <div className="field"><label htmlFor="bd-new">New board</label><input id="bd-new" className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="For example: Workbench ideas" autoComplete="off" required /></div>
        <ErrorLine error={error} />
        <div className="row"><button className="btn btn-primary" disabled={pending || !name.trim()}><Icon name="plus" size={18} />{pending ? "Creating…" : "Create board"}</button></div>
      </form>
      <div className="bl-filters" role="search">
        <div className="field bl-grow"><label htmlFor="bf-q">Search boards</label><input id="bf-q" className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, description or project" autoComplete="off" /></div>
        <div className="field"><label htmlFor="bf-s">Show</label>
          <select id="bf-s" className="select" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="all">All boards</option><option value="unassigned">Unassigned (no project)</option><option value="linked">Linked to a project</option></select></div>
        <label className="inline-check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived{hiddenCount ? ` (${hiddenCount})` : ""}</label>
      </div>
      {shown.length === 0
        ? <p className="empty-inline">{boards.length === 0 ? "No boards yet. Name one above to start collecting ideas." : archived ? "No archived boards match." : "No boards match."}</p>
        : <div className="bl-tiles">{shown.map((b) => <BoardTile key={b.id} b={b} actions />)}</div>}
    </div>
  );
}
