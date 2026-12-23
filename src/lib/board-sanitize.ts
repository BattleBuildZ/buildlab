import { z } from "zod";
import { KINDS, type Item, type Kind } from "@/lib/board-model";

// What the server accepts for a board item. Anything unknown is dropped, text is length-capped, links must be http(s),
// and a stored file must sit in this person's own boards folder. Runs on the server before anything is saved.

const str = (max: number) => z.string().max(max).optional();
const httpUrl = z.string().max(2000).refine((s) => /^https?:\/\//i.test(s), "Links must start with http:// or https://");
const optUrl = httpUrl.optional().or(z.literal("").transform(() => undefined));
const color = z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional();
const num = z.number().finite().optional();

const checklistItem = z.object({ id: z.string().max(60), text: z.string().max(300), done: z.boolean() });

export function dataSchema(kind: Kind, uid: string) {
  const path = z.string().max(500).refine((p) => p.startsWith(`${uid}/boards/`) && !p.includes(".."), "That file is not on your boards.");
  switch (kind) {
    case "text": return z.object({ text: str(5000), color });
    case "image": return z.object({ path, name: str(200), mime: str(100), nw: num, nh: num, caption: str(300) });
    case "link": return z.object({ url: httpUrl, title: str(300), description: str(600), image: optUrl, site: str(100) });
    case "video": return z.object({ url: httpUrl, videoId: z.string().regex(/^[\w-]{11}$/), title: str(300) });
    case "product": return z.object({ name: str(200), url: optUrl, price: str(40), store: str(100), notes: str(1000), image: optUrl });
    case "file": return z.object({ path, name: str(200), mime: str(100), size: num });
    case "checklist": return z.object({ title: str(120), color, items: z.array(checklistItem).max(200) });
    case "group": return z.object({ title: str(120), color });
  }
}

const coord = z.number().finite().min(-1_000_000).max(1_000_000);
export const itemSchema = () => z.object({
  id: z.string().uuid(),
  kind: z.enum(KINDS),
  x: coord, y: coord,
  w: z.number().finite().min(20).max(20000), h: z.number().finite().min(20).max(20000),
  z: z.number().int().min(-1_000_000).max(1_000_000),
  parentId: z.string().uuid().nullable(),
  data: z.record(z.string(), z.unknown()),
});

export type Cleaned = { ok: true; item: Item } | { ok: false; error: string };
export function cleanItem(raw: unknown, uid: string): Cleaned {
  const base = itemSchema().safeParse(raw);
  if (!base.success) return { ok: false, error: base.error.issues[0]?.message ?? "An item on this board is not valid." };
  const d = dataSchema(base.data.kind, uid).safeParse(base.data.data);
  if (!d.success) return { ok: false, error: `${base.data.kind}: ${d.error.issues[0]?.message ?? "not valid"}` };
  if (JSON.stringify(d.data).length > 20000) return { ok: false, error: "One item holds too much. Shorten its text." };
  return { ok: true, item: { ...base.data, data: d.data as Record<string, unknown> } };
}
