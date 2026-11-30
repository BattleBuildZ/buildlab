"use client";

import { pinInfo, type BoardDef, type Header, type HeaderPin } from "@/lib/gpio/boards";
import type { PinState } from "@/lib/gpio/validate";

type P = { pin: HeaderPin; header: Header };
const PITCH = 26;

// The board drawn as a vector diagram: every header pin is selectable. Schematic only, not to scale.
export default function BoardSvg({ board, stateOf, selectedId, onSelect }: {
  board: BoardDef;
  stateOf: (gpio: number) => PinState;
  selectedId: string | null;
  onSelect: (pin: HeaderPin, header: Header) => void;
}) {
  const wide = board.headers.some((h) => h.side === "top" || h.side === "bottom");

  function node(p: P, cx: number, cy: number, outward: "left" | "right" | "up" | "down") {
    const { pin } = p;
    const gp = pin.kind === "gpio" && pin.gpio !== undefined;
    const st = gp ? stateOf(pin.gpio as number) : null;
    const sel = selectedId === pin.id;
    const info = gp ? pinInfo(board, pin.gpio as number) : null;
    const glyph = st?.tested ? "✓" : st?.state === "conflict" ? "!" : st?.state === "reserved" ? "–" : "";
    const desc = gp
      ? `${pin.label}, GPIO${pin.gpio}, ${st!.state}${st!.restricted ? ", restricted" : ""}${st!.inputOnly ? ", input only" : ""}${st!.tested ? ", tested" : ""}`
      : `${pin.label}, ${pin.kind === "ground" ? "ground" : pin.kind === "power" ? "power" : pin.kind === "reset" ? "reset or enable" : "not connected"}`;
    const off = outward === "left" ? [-17, 0] : outward === "right" ? [17, 0] : outward === "up" ? [0, -17] : [0, 17];
    return (
      <g key={pin.id} className="gp-pin" data-kind={pin.kind} data-state={st?.state ?? "none"} data-selected={sel || undefined} data-pin-id={pin.id}
        role="button" tabIndex={0} aria-label={desc} aria-pressed={sel}
        onClick={() => onSelect(pin, p.header)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(pin, p.header); } }}>
        <title>{desc}</title>
        {gp ? <circle className="body" cx={cx} cy={cy} r={9} /> : <rect className="body" x={cx - 8} y={cy - 8} width={16} height={16} rx={3} />}
        {glyph ? <text className="glyph" x={cx} y={cy + 0.5}>{glyph}</text> : null}
        {st?.restricted && info ? <circle className="ring-restricted" cx={cx} cy={cy} r={13} /> : null}
        {sel ? <circle className="ring-selected" cx={cx} cy={cy} r={16} /> : null}
        <circle className="ring-focus" cx={cx} cy={cy} r={19} />
        {st?.inputOnly ? (
          <g transform={`translate(${cx + off[0] * 1.35},${cy + off[1] * 1.35})`}><rect className="tag" x={-8} y={-5.5} width={16} height={11} rx={3} /><text className="tag-text" x={0} y={0.5}>IN</text></g>
        ) : null}
      </g>
    );
  }

  if (!wide) {
    const [left, right] = [board.headers.find((h) => h.side === "left"), board.headers.find((h) => h.side === "right")];
    const n = Math.max(left?.pins.length ?? 0, right?.pins.length ?? 0);
    const top = board.usb === "top" ? 74 : 44;
    const bodyH = n * PITCH + 40 + (board.usb === "top" || board.usb === "bottom" ? 20 : 0);
    const W = 400, H = bodyH + 90;
    const y0 = top + (board.usb === "top" ? 22 : 0);
    return (
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${board.name} pin diagram`}>
        <rect className="gp-body" x={100} y={top - 14} width={200} height={bodyH} rx={14} />
        <rect className="gp-chip" x={150} y={y0 + n * PITCH * 0.25} width={100} height={n * PITCH * 0.45} rx={6} />
        {board.usb === "top" ? <><rect className="gp-usb" x={170} y={top - 30} width={60} height={26} rx={4} /><text className="gp-usb-label" x={200} y={top - 14} textAnchor="middle">USB</text></> : null}
        {board.usb === "bottom" ? <><rect className="gp-usb" x={170} y={top - 14 + bodyH - 4} width={60} height={26} rx={4} /><text className="gp-usb-label" x={200} y={top - 14 + bodyH + 12} textAnchor="middle">USB</text></> : null}
        {left?.pins.map((pin, i) => { const cy = y0 + i * PITCH; return (<g key={pin.id}>{node({ pin, header: left }, 122, cy, "left")}<text className="gp-label" x={140} y={cy + 4}>{pin.label}</text></g>); })}
        {right?.pins.map((pin, i) => { const cy = y0 + i * PITCH; return (<g key={pin.id}>{node({ pin, header: right }, 278, cy, "right")}<text className="gp-label" x={260} y={cy + 4} textAnchor="end">{pin.label}</text></g>); })}
      </svg>
    );
  }

  // Boards with headers along the top and bottom edges (Arduino Uno).
  const GAP = 22, STEP = 30, X0 = board.usb === "left" ? 90 : 50;
  const tops = board.headers.filter((h) => h.side === "top"), bottoms = board.headers.filter((h) => h.side === "bottom");
  const rowW = (hs: Header[]) => hs.reduce((n, h) => n + h.pins.length * STEP, 0) + Math.max(0, hs.length - 1) * GAP;
  const W = X0 + Math.max(rowW(tops), rowW(bottoms)) + 40, H = 230;
  const row = (hs: Header[], cy: number, up: boolean) => {
    let x = X0 + 15;
    return hs.map((h) => {
      const els = h.pins.map((pin, i) => {
        const cx = x + i * STEP;
        return (<g key={pin.id}>{node({ pin, header: h }, cx, cy, up ? "up" : "down")}<text className="gp-label" transform={`translate(${cx + 4},${up ? cy + 20 : cy - 20}) rotate(-90)`} textAnchor={up ? "end" : "start"}>{pin.label}</text></g>);
      });
      x += h.pins.length * STEP + GAP;
      return <g key={h.id}>{els}</g>;
    });
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${board.name} pin diagram`}>
      <rect className="gp-body" x={X0 - 10} y={10} width={W - X0 - 20} height={H - 20} rx={14} />
      {board.usb === "left" ? <><rect className="gp-usb" x={X0 - 52} y={H / 2 - 28} width={54} height={56} rx={4} /><text className="gp-usb-label" x={X0 - 25} y={H / 2 + 3} textAnchor="middle">USB</text></> : null}
      {row(tops, 36, true)}
      {row(bottoms, H - 36, false)}
    </svg>
  );
}
