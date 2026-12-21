import Link from "next/link";
import { Icon } from "@/components/buildlab/icons";

export type AttachedDesign = { id: string; name: string; updated: string };

// 3D designs attached to this project from the 3D Designs tool. Opening one goes to the tool; sending its printed parts to
// the Print Checklist happens there, under "Export and project".
export default function DesignsSection({ designs, listHref, openBase }: { designs: AttachedDesign[]; listHref: string; openBase: string }) {
  return (
    <section id="designs" className="card section" aria-labelledby="h-designs">
      <div className="section-head">
        <div>
          <h2 id="h-designs" className="bl-sec-h"><span className="bl-badge" style={{ background: "#dcd6ff" }}><Icon name="box" /></span>3D Designs</h2>
          <p className="hint">Designs from the 3D Designs tool that are attached to this project. Send their printed parts to the Print Checklist from inside the design.</p>
        </div>
        <Link className="btn no-print" href={listHref}>Open 3D Designs</Link>
      </div>
      {designs.length === 0 ? (
        <p className="empty-inline">No design is attached. Open a design in the 3D Designs tool and choose this project under Export and project.</p>
      ) : (
        <ul className="stack" style={{ padding: 0, margin: 0, listStyle: "none" }}>
          {designs.map((d) => (
            <li key={d.id} className="row" style={{ justifyContent: "space-between" }}>
              <span><b>{d.name}</b> <span className="hint">edited {new Date(d.updated).toLocaleDateString()}</span></span>
              <Link className="btn btn-sm" href={`${openBase}/${d.id}`}>Open</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
