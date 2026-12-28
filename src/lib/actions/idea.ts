"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createBuildProject } from "@/lib/actions/build";
import { descriptionFromIdea, presetsFromIdea, titleFromIdea } from "@/lib/idea";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

const input = z.object({ text: z.string().trim().max(8000, "Keep the first message under 8,000 characters. You can add more in the chat."), firstFile: z.string().max(200).nullish() });

// "What are we building today?": a Planning project is created from the first message. Planning has no limit, so this never needs a slot.
export async function createProjectFromIdea(raw: unknown): Promise<ActionResult<{ id: string; name: string }>> {
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the message and try again." };
  if (!p.data.text && !p.data.firstFile) return { ok: false, error: "Tell me what you are building, or attach something to start from." };
  const name = titleFromIdea(p.data.text, p.data.firstFile);
  const made = await createBuildProject({ name, stage: "backlog", start: "blank", presets: presetsFromIdea(p.data.text) });
  if (!made.ok) return made;
  const id = made.data!.id;
  if (p.data.text) {
    const supabase = await createClient();
    const up = await supabase.from("projects").update({ description: descriptionFromIdea(p.data.text) }).eq("id", id).select("id");
    if (up.error) return { ok: true, data: { id, name } }; // the project exists; the description is a convenience
  }
  revalidatePath("/", "layout");
  return { ok: true, data: { id, name } };
}
