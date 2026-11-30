import type { Wire, WireEnd } from "@/lib/gpio/parts";

// A wiring diagram as rows: board end, the wire (with any resistor in the middle), part end. Colour is a suggestion and is
// always written out, so the diagram reads without colour.
const SWATCH: Record<string, string> = { red: "#c0392b", black: "#222", yellow: "#d4a800", green: "#2e8b57", blue: "#2f6fbf", orange: "#d9731a" };
const KIND: Record<WireEnd["kind"], string> = { gpio: "Board pin", power: "Board power", ground: "Board ground", external: "External supply", part: "Part", node: "Junction" };

function End({ e }: { e: WireEnd }) {
  return (
    <div className="gw-end" data-kind={e.kind}>
      <span className="gw-kind">{KIND[e.kind]}</span>
      <b>{e.label}</b>
    </div>
  );
}

export default function WiringDiagram({ boardName, partName, wires }: { boardName: string; partName: string; wires: Wire[] }) {
  return (
    <figure className="gw-diagram" aria-label={`Wiring diagram: ${partName} to ${boardName}`}>
      <div className="gw-head" aria-hidden="true"><span>{boardName}</span><span>{partName}</span></div>
      <ol className="gw-wires">
        {wires.map((w, i) => (
          <li key={w.id} className="gw-wire">
            <End e={w.from} />
            <div className="gw-line" style={{ ["--wire" as string]: SWATCH[w.color] ?? "#555" }}>
              <span className="gw-num" aria-hidden="true">{i + 1}</span>
              <span className="gw-path" aria-hidden="true">{w.via ? <i>{w.via}</i> : null}</span>
              <span className="gw-colour">{w.color} wire{w.via ? `, through the ${w.via}` : ""}</span>
            </div>
            <End e={w.to} />
            {w.note ? <p className="gw-note">{w.note}</p> : null}
          </li>
        ))}
      </ol>
      <figcaption className="hint">Schematic of the connections, not a photograph. Wire colours are only a suggestion; use what you have, but keep red for power and black for ground.</figcaption>
    </figure>
  );
}
