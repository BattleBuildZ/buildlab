# BuildLab 2.0: architecture review, plan and status

Branch: `buildlab-2.0` (from `main` at commit b6dde82, the Dust Collection update). Same repository, same Supabase project, same auth, same storage, same Vercel project. Nothing here is deployed, and no migration has been applied to any shared database.

## 1. How V2 runs next to V1

| Question | Decision |
| --- | --- |
| Where does V2 live? | Under `/v2/...` in the same Next.js app (route group `src/app/(v2)/v2`). V1 routes are untouched. |
| How is it switched on? | Environment variable `BUILDLAB_V2=on`. Unset or anything else: every `/v2` URL returns 404 and V1 shows no link to it. Set it on the Vercel **Preview** environment only. |
| How do I get back to V1? | Every V2 page has "Classic BuildLab" in the header (goes to `/` and `/projects/<id>` for the same project). Unset the variable to hide V2 completely. V2 data stays in its own tables and is not touched by turning the flag off. |
| Can a preview write to live data? | Not by default. V2 writes are refused unless the Supabase host is `localhost` / `127.0.0.1`, or its hostname equals `BUILDLAB_V2_WRITE_HOST`. A preview that points at the live database is therefore read-only until the owner sets that variable on purpose. The Settings page shows the current state. See `src/lib/v2/target.ts`. |
| Authorization | Unchanged: owner-only row-level security (`owner_id = auth.uid()`), with new tables also checking that the project belongs to the same owner. `project_members` exists but no V1 policy uses it, so V2 does not invent sharing. Reader/editor roles are a later change that has to start in V1's policies. |

## 2. What exists today (V1 inventory)

Routes: dashboard, projects (summary, workbench, cut list, hardware, print checklist, files, steps), optimizer, instructions print page, modules / hardware / sequence / review / firmware (Smart Workbench), updates (Dust Collection revision 2), 3D Designs tool, electronics (projects, inventory, locations, test bench, history), calculator, converter, settings.

Tables (migrations 0001 to 0011): `projects`, `project_members` (unused), `project_assets` (files in the private `project-files` bucket under `{user id}/{project id}/`), `project_documents`, `drawing_pages`, `assemblies`, `cut_list_items` + dimensions + units, `hardware_items`, `print_parts` + files, `build_phases`, `build_steps`, `build_step_links`, electronics inventory and test bench tables, `project_components`, `project_models`, `designs`, `electronics_projects`, GPIO tables, optimizer tables, module / BOM / review / firmware tables, `import_runs`.

## 3. Mapping the brief to what exists

| Brief concept | Reused | Extended (additive columns) | New |
| --- | --- | --- | --- |
| Project | `projects`, soft delete, ownership | `project_v2_settings` holds presets and enabled workspaces | Create-project presets and templates |
| Step group | `build_phases` | none | none |
| Step | `build_steps` (same IDs, title, instructions, `completed_at`, `phase_id`) | `sort_key`, `archived_at`, `revision`, `optional`, `est_minutes`, `notes` | `step_revisions` |
| Block | none | none | `step_blocks` (stable ID, type, payload, resource link, locator, quantity) |
| Check item | none | none | `step_checks` |
| Dependency | `build_phase_deps` (phases only) | none | `step_dependencies` |
| Resource registry | `project_assets`, `hardware_items`, `cut_list_items`, `print_parts`, `bom_parts` stay the owners of their records | none | `resources` (+ `resource_revisions`) point at them with a validated `ref_table` / `ref_id`, or hold their own text (code) |
| Code and boards | `gpio_assignments`, `electronics_project_boards` stay as they are | none | code and board resources; immutable code revisions |
| Build run and result | `build_steps.completed_at` mirrors the primary run so V1 still shows progress | none | `build_runs`, `step_results`, `step_notes`, `build_cursors` |
| Import | `import_runs` (Dust Collection update) untouched | none | `import_batches`, `import_map` (project, source key, type, external id to internal id, last snapshot) |
| Inventory, costs, 3D, cut list, tests, GPIO | all stay in their V1 tables and screens | none | M2 reaches them through resource links |

### Consistency rules this sequence relies on
- **Stable identity.** A step, block, check and resource each have a UUID created once. Their order is a text `sort_key` (fractional, so moving one item changes one row). `build_steps.sort_order` is renumbered in the same transaction so V1 keeps the same order. Displayed step numbers are computed.
- **One record, two views.** V2 reads and writes `build_steps` itself. A step added in V1 appears in V2 (its `sort_key` is filled on first open). A step added in V2 appears in V1. Completion in the project's primary run mirrors to `completed_at`; extra runs (a second physical build) do not.
- **No double counting.** A resource is registered once and linked many times. Links carry a `qty_kind` of `reference` (does not add to materials) or `additional`. M2 totals only count the resource's own quantity plus `additional` links, so the number of linked steps never changes a total.
- **Atomic changes.** Import apply, step move, duplicate, complete and undo are database functions (`v2_*`), so each is one transaction.
- **Revisions.** Any content change to a step bumps `revision` and stores an immutable snapshot. Each result records the revision it was done against. A newer revision shows "Review needed" and keeps the old result.

## 4. Implementation sequence

1. **M1 (this branch):** migration 0012, `/v2` shell and navigation, create project with presets, Overview, Build (outline, editor, blocks, checks, dependencies, drag and keyboard reorder, duplicate, archive and restore, undo), linked resources and backlinks, import (paste, Markdown, JSON, companion files) with a diff against what is there, Workshop Mode, board and code resources with revisions, templates (Automated Dust Collection switch test, plywood stool), Files tab.
2. **M1.5 (AI Build Assistant, own commit on this branch):** migration 0013, a provider interface for Anthropic Claude and OpenAI, server-side keys, usage tracking and a monthly spending limit, project- and step-aware chat, instruction generation, and reviewed changes (Ask / Suggest / Apply, with preview, history and undo). Core features never depend on it. See section 8.
3. **M2:** link design, cut list, inventory, wiring and test results to steps ("Use in build step"), canvas-first 3D editor refresh, board pin filter.
4. **M3:** Monaco, Arduino CLI desktop helper, verify / upload / monitor.
5. **M4:** PDF page extraction, OCR, photo batches, video embeds, offline project download, export (PDF, Markdown, portable package, read-only manual).

## 5. Backup and recovery plan (required before migration 0012 is applied to the shared database)

1. Take a Supabase backup first (Dashboard, Database, Backups; or `pg_dump` of the `public` schema). Note the time. Storage objects are not changed by 0012, so they need no copy.
2. Run `supabase/migrations/0012_buildlab_v2.sql` in the SQL editor. It is additive and safe to run twice: new tables, new nullable columns, new functions. It changes no existing row except that it can fill nothing: it does not backfill.
3. Verify: `select count(*) from build_steps;` is the same before and after; V1 project page, steps and Workbench still open.
4. **Rollback:** the V1 app never reads the new tables or columns, so turning `BUILDLAB_V2` off is a complete rollback of behaviour. To also remove the schema: `supabase/rollbacks/0012_buildlab_v2_down.sql` drops only the V2 tables, functions and the added `build_steps` columns. That deletes V2 data (steps' V2 blocks, runs, results, imports). `build_steps` rows themselves, their titles, text and completion are not deleted.
5. Restore from the backup only if the schema itself is damaged; it is not needed for a normal rollback.

## 6. Status (updated as work proceeds)

See section 7 for Milestone 1 and section 8 for Milestone 1.5.

## 7. Milestone 1: what was built, tested and not done

**Built and working (tested on a local Postgres with made-up data):**

- `/v2` behind `BUILDLAB_V2=on`; 404 with the flag off; classic BuildLab unchanged. Write guard: V2 saves only to a local database or the host named in `BUILDLAB_V2_WRITE_HOST`.
- Home, Projects (name-only create, optional type, template or import), project Overview with Resume / Add first step, show and hide workspaces without losing data, Files (the classic files panel).
- Build: step outline with groups, drag handle and arrow buttons, search, new, duplicate, archive and restore, undo toast, step editor (title first, description, group, optional, minutes, waits-for, blocks, checks and measurements, linked resources with locations and reference/additional quantity, earlier versions with restore as a new version, notes).
- Import: paste, Markdown, JSON and companion files; split rule; "create a sequence" at a chosen point or "add to current step"; source and preview side by side; new / changed / unchanged / kept / conflict / needs-decision; Keep mine / Use incoming / Keep both; cancel writes nothing; atomic apply; undo; import log; re-import by source key without duplicates.
- Workshop Mode: opens on the last unfinished step, large title, warnings, parts and tools, references, checks and readings that autosave, Previous / Next that only navigate, Complete & continue that validates on the server, optional skips with a reason, blocked steps with a link to the prerequisite, failure shown with Retry, full screen, keyboard arrows (not while typing), issues and notes, "Review needed" when a finished step is edited later.
- Code: files with saved versions, line numbers, line highlight from a step link, compare with the previous version, restore as a new version, download, links back to the step.
- Templates: Automated Dust Collection switch check (with the three-switch sketch) and plywood stool (no invented sizes).

**Tests actually run:** type check, lint, 237+ unit tests (including the import planner against the supplied dust-selector fixtures, with Postgres-style key reordering), SQL tests 06 to 10, a production build, and browser runs on a local stack covering create, import, repeat import, local edit then update import (conflict, cancel, apply, undo), Workshop (required checks, autosave, simulated network failure and retry, blocked prerequisite, keyboard, completion mirrored to classic), code versions and diff, review-needed, stool template, hiding a workspace, a classic project opened in 2.0, flag off, 375 px layouts.

**Not done in M1 (planned):** Monaco and Arduino CLI verify / upload (M3); PDF and OCR import and photo attachments in Workshop Mode (M4); offline mode (M4); linking designs, cut lists, inventory and wiring to steps, and pin diagram, saved 3D view and exploded view blocks (M2); sharing roles; classic screens do not show blocks or checks (only title, description and completion).

**Known limitations:** after undoing an import, re-importing the same source keeps your reverted version rather than re-applying the incoming one. Everything was exercised only on a local database, never on the live Supabase project or on Vercel.

