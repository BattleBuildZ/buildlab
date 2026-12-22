import Link from "next/link";
import type { GroupTile } from "@/lib/build/groups";
import { Icon, groupLook } from "./icons";

// The build groups as a grid of tiles. Choosing a tile only chooses which group's steps are shown; it never changes progress.
// With onSelect the tiles are buttons (Build screen); with hrefFor they are links (Overview).
export default function GroupGrid({ tiles, selectedId, hrefFor, onSelect, extra, add }: {
  tiles: GroupTile[]; selectedId: string | null; hrefFor?: (id: string) => string; onSelect?: (id: string) => void;
  extra?: (id: string) => React.HTMLAttributes<HTMLElement>; add?: React.ReactNode;
}) {
  return (
    <section className="bl-groups" aria-labelledby="bl-groups-h">
      <h2 id="bl-groups-h">Build groups</h2>
      {tiles.map((t) => {
        const look = groupLook(t.name);
        const selected = t.id === selectedId;
        const waiting = t.state === "blocked";
        const finished = t.state === "done";
        const cls = `bl-tile${selected ? " on" : ""}`;
        const inner = (
          <>
            <span className="bl-badge" style={{ background: look.tint }}><Icon name={look.icon} /></span>
            <span className="bl-tile-state" aria-hidden="true">{selected ? <Icon name="tiles" /> : waiting ? <Icon name="clock" /> : finished ? <Icon name="check" /> : null}</span>
            <span className="bl-tile-name">{t.name}</span>
            <small>{t.done} of {t.total} step{t.total === 1 ? "" : "s"} · {t.pct}%{waiting ? " · Waiting" : finished ? " · Done" : ""}</small>
          </>
        );
        return onSelect
          ? <button key={t.id} type="button" className={cls} aria-pressed={selected} onClick={() => onSelect(t.id)} {...(extra?.(t.id) as React.ButtonHTMLAttributes<HTMLButtonElement>)}>{inner}</button>
          : <Link key={t.id} href={hrefFor!(t.id)} scroll={false} className={cls} aria-current={selected ? "true" : undefined}>{inner}</Link>;
      })}
      {add}
    </section>
  );
}
