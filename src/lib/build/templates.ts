import dust from "./fixtures/dust-selector.json";
import { DUST_PORTS_INO } from "./fixtures/dust-ports";
import { type Doc, validateGuide } from "./guide";
import type { Preset } from "./features";

// Templates are only used when a person chooses one. Nothing here is ever created on its own.
export type Template = { id: string; title: string; summary: string; presets: Preset[]; doc: Doc; files: Record<string, string> };

const dustDoc = (() => { const v = validateGuide(dust); if (!v.ok) throw new Error("The dust-selector template is invalid"); return v.doc; })();

// A plain plywood stool. Sizes are left for the maker to fill in: nothing here invents a dimension.
const stoolDoc: Doc = {
  sourceKey: "plywood-stool", projectTitle: "Plywood stool", unstructured: false,
  resources: [
    { id: "plywood", kind: "part", title: "Plywood for the seat and legs" },
    { id: "glue", kind: "part", title: "Wood glue" },
    { id: "fasteners", kind: "part", title: "Screws or dowels" },
    { id: "saw", kind: "tool", title: "Saw for cutting plywood" },
    { id: "sander", kind: "tool", title: "Sander and sandpaper" },
    { id: "clamps", kind: "tool", title: "Clamps" },
  ],
  steps: [
    { id: "plan", title: "Plan the stool and gather materials", group: "Prepare", requires: [],
      blocks: [
        { id: "plan-size", type: "action", text: "Decide the seat size and the stool height. Write them in the cut list in mm and in." },
        { id: "plan-parts", type: "resource", text: "Plywood, glue and fasteners are on the bench.", resourceId: "plywood" },
        { id: "plan-fasteners", type: "resource", text: "Fasteners chosen and counted.", resourceId: "fasteners" },
      ],
      checks: [{ id: "plan-sizes", text: "Seat size and height written in the cut list", required: true }, { id: "plan-gathered", text: "Materials gathered", required: true }] },
    { id: "cut", title: "Cut the pieces", group: "Build", requires: ["plan"],
      blocks: [
        { id: "cut-warning", type: "warning", text: "Wear eye and ear protection. Keep hands clear of the blade. Support the plywood so the cut piece cannot kick back." },
        { id: "cut-tool", type: "resource", text: "Use the saw you are comfortable with.", resourceId: "saw" },
        { id: "cut-action", type: "action", text: "Cut each piece to the size in the cut list. Mark each piece with its name as you cut it." },
      ],
      checks: [{ id: "cut-done", text: "Every piece cut and labelled", required: true }] },
    { id: "dry-fit", title: "Dry fit", group: "Build", requires: ["cut"],
      blocks: [{ id: "dry-action", type: "action", text: "Assemble the stool without glue. Check that the legs are square to the seat and that it sits flat." }],
      checks: [{ id: "dry-square", text: "Legs square to the seat", required: true }, { id: "dry-flat", text: "Stool sits flat", required: true }] },
    { id: "assemble", title: "Glue and assemble", group: "Build", requires: ["dry-fit"],
      blocks: [
        { id: "asm-clamps", type: "resource", text: "Clamp while the glue sets.", resourceId: "clamps" },
        { id: "asm-glue", type: "resource", text: "Spread glue on each joint, then fasten.", resourceId: "glue" },
        { id: "asm-wipe", type: "action", text: "Wipe off squeezed-out glue before it dries." },
      ],
      checks: [{ id: "asm-set", text: "Glue has set", required: true }] },
    { id: "sand", title: "Sand and finish", group: "Finish", requires: ["assemble"], optional: true,
      blocks: [
        { id: "sand-tool", type: "resource", text: "Sand all edges and faces.", resourceId: "sander" },
        { id: "sand-finish", type: "text", text: "Add the finish you prefer. This step can be skipped for a raw stool." },
      ],
      checks: [] },
    { id: "check", title: "Final check", group: "Finish", requires: ["assemble"],
      blocks: [{ id: "final-test", type: "action", text: "Stand the stool on a flat surface and press on each corner of the seat. Check that it does not rock or creak." }],
      checks: [{ id: "final-rock", text: "No rocking", required: true }, { id: "final-edges", text: "Edges safe to touch", required: true }] },
  ],
};

export const TEMPLATES: Template[] = [
  { id: "plywood-stool", title: "Plywood stool", summary: "A woodworking project with no electronics. Six steps from planning to a final check. Sizes are yours to fill in.", presets: ["woodworking"], doc: stoolDoc, files: {} },
  { id: "dust-switch-check", title: "Automated Dust Collection: switch check", summary: "An electronics project. Wire three port switches to an Arduino Uno R3 and verify them with a USB-only diagnostic sketch. No motor or vacuum is connected.", presets: ["electronics"], doc: dustDoc, files: { "references/DustPorts.ino": DUST_PORTS_INO } },
];
export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);
