"use server";

import { z } from "zod";
import { applyPlan } from "@/lib/server/dust-update";
import { fail, uuid } from "@/lib/server/modules-common";
import type { ActionResult } from "@/lib/result";
import type { ApplyReport } from "@/lib/updates/plan-types";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

// Applies revision dust-selector-uno-v2 to one project. `skip` lists the suggestions you un-ticked on the preview; the plan is
// worked out again here from the database, so a stale preview can never apply anything it did not show.
export async function applyDustUpdate(projectId: string, skip: unknown): Promise<ActionResult<ApplyReport>> {
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const sk = z.array(z.string().max(120)).max(500).safeParse(skip ?? []);
  if (!sk.success) return fail("Check the form and try again.");
  const supabase = await createClient();
  const res = await applyPlan(supabase, projectId, new Set(sk.data));
  revalidatePath(`/projects/${projectId}/updates/dust-selector-uno-v2`);
  return res.ok ? { ok: true, data: res.report } : fail(res.error);
}
