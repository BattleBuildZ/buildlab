# BuildLab

One app for workshop projects: Overview, Design (3D designs, cut list, cut optimizer, print parts), Components (hardware and the electronics inventory), Wiring (GPIO), Build (instructions, import, Workshop Mode), Code, Testing (experiments, completion criteria, test bench and history) and Files. A Build Assistant can propose changes you approve. Lengths are kept in millimetres and inches as separate values; nothing converts one into the other.

Stack: Next.js (App Router) on Vercel, Supabase (Postgres, auth, storage). Repository `BattleBuildZ/buildlab`, Vercel project `buildlab`, Supabase project `nzwawunznqsqrnkqnvvp`.

## Where things are

| Area | Code |
| --- | --- |
| Pages | `src/app/(main)/(shell)` (with navigation), `(bare)` (Workshop Mode, print views, design editor), `q/[token]` (QR labels) |
| Downloads (CSV) | `src/app/(downloads)`: `/inventory/export`, `/history/export`, `/projects/[id]/cut-list/export`, `/projects/[id]/optimizer/purchasing` |
| Build data and rules | `src/lib/build`, `src/lib/server/build-data.ts`, `src/lib/actions/build.ts` |
| Assistant | `src/lib/ai`, `src/lib/actions/ai.ts` |
| Designs | `src/lib/design`, `src/components/design` |
| Database | `supabase/migrations` (0001 to 0013), `supabase/pending` (not applied, see below), `supabase/tests` |

## Setup

1. Run the migrations in `supabase/migrations` in order (0001 to 0013) in the Supabase SQL editor.
2. Copy `.env.local.example` to `.env.local` and fill in the Supabase URL and publishable key.
3. `npm install`, `npm run dev`.

## Environment variables

| Variable | Effect |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The Supabase project. |
| `BUILDLAB_AI=on` | Shows the Build Assistant. Needs migration 0013 and one API key below. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Provider keys. Server only, never shown or stored in the database. |
| `BUILDLAB_AI_MODEL_ANTHROPIC`, `BUILDLAB_AI_MODEL_OPENAI`, `BUILDLAB_AI_PRICES` | Optional model and price overrides. |
| `BUILDLAB_AI_MOCK=on` | Local testing only: a built-in fake provider (works only against a local database). |

`BUILDLAB_V2` and `BUILDLAB_V2_WRITE_HOST` are no longer used and can be deleted from Vercel.

## Database cleanup (pending, needs approval)

`supabase/pending/` holds files that are **not** applied automatically:

- `0014_inventory.sql`: read only. Counts what the cleanup would remove.
- `0014_cleanup_legacy.sql`: drops the retired Smart Workbench, Workbench 3D model and Dust Collection update tables, columns and functions. Keeps accounts, settings, Build, Designs, inventory and everything else listed in the file.
- `0015_reset_project_data.sql`: optional. Deletes all projects (and so all project data) so BuildLab starts clean.

Some database objects keep a `v2` prefix (`v2_complete_step`, `project_v2_settings` and so on). They are internal names; renaming them would tie the app deploy to the migration, so they were left alone.

## Archive of the old app

The last state that still contained the old Classic screens is kept in Git as the tag and branch `classic-archive`.

## Tests

`npm test` (unit), `npm run lint`, `npx tsc --noEmit`. Database behaviour tests: `bash supabase/tests/run.sh` against a local scratch Postgres (add `--cleanup` to also test `0014`). Never point it at a real project.

## Build Assistant

**What it is.** A collapsible panel on every screen. It is tied to the project open on the page and, when a step is open, to that step. Conversations are saved per project and per step. It answers questions, writes proposals for you to review, and applies one only when you press Apply. It can be switched off at three levels (server, account, project), and every core feature works without it.

**Permissions (set per conversation):**

| Mode | What the assistant can do |
|---|---|
| Ask | Answer in words. It is told it cannot propose changes, and any proposal it still sends is discarded. |
| Suggest | Write one proposal per answer. Nothing changes. |
| Apply | You can apply a proposal, but only after previewing it and pressing Apply. The database refuses to mark a proposal applied unless the conversation is in Apply mode. |

The assistant has no tools. It cannot turn on equipment, upload firmware, buy anything, tick checks, finish steps or mark a test as passed, and its proposals cannot carry any of those fields (the schema rejects unknown fields, resource and media blocks, readings and scripts).

**Proposals (first implementation):**

- *Change to the open step* (`step_content`): new blocks and checks for that step. Linked resource and media blocks and measured readings are kept in place. A check whose wording is unchanged keeps its id. Apply writes a new step revision through `v2_write_step` and is refused if the step moved on since the proposal was written ("out of date"). Undo restores the earlier revision as another new revision, and is refused if the step was edited after the apply (its history still has every version).
- *New steps* (`new_steps`): added at the end through the existing import engine, recorded as an import with source `ai`. Undo is the import undo.

**Setup (server environment, never in the browser or the database):**

| Variable | Purpose |
|---|---|
| `BUILDLAB_AI=on` | Shows the assistant. Anything else hides it completely. |
| `ANTHROPIC_API_KEY` | Key for Anthropic Claude. |
| `OPENAI_API_KEY` | Key for OpenAI. |
| `BUILDLAB_AI_MODEL_ANTHROPIC`, `BUILDLAB_AI_MODEL_OPENAI` | Optional default model names. A model typed in Settings wins. |
| `BUILDLAB_AI_PRICES` | Optional JSON price override, for example `{"claude-sonnet":{"in":3,"out":15}}` in US dollars per million tokens. |
| `BUILDLAB_AI_MOCK=on` | Local testing only. Adds a built-in test provider that never contacts anything, and only works against a local database. |

Then run migration 0013 (after taking the backup in section 5), open Settings, turn the assistant on, choose a provider and set a monthly limit (default US$5.00).

**What is sent to the provider.** When you ask a question, the assistant is sent: the project name and description, all step titles and progress, the open step in full, linked resource titles, the parts list, the cut list (with mm and in), GPIO assignments, the current text of up to four code files (long files are shortened), the names and stock counts of your electronics inventory, and the titles (not contents) of reference documents. Photos, file contents of reference documents and other projects are not sent. "What the assistant could see" in the panel lists exactly what was included for each answer and where something was shortened to fit.

**Cost and limits.** Each call is checked before it is made against the monthly limit using a worst case, and recorded afterwards. Blocked and failed calls are logged. Costs are estimates from a price table in `src/lib/ai/providers.ts`, not your provider's bill. Unknown models are priced high on purpose. Usage rows survive deleting a project or conversation.

**Data (migration 0013, additive):** `ai_settings`, `project_ai_settings`, `ai_conversations`, `ai_messages`, `ai_usage`, `ai_proposals`, the `ai` import source, and the functions `ai_check_refs`, `ai_proposal_guard`, `ai_proposal_mode_guard`, `ai_month_spend_micros`. All tables are owner-only. Messages and usage cannot be edited. Rollback: `supabase/rollbacks/0013_buildlab_ai_down.sql` (drops the AI tables; applied proposals stay in the build as ordinary revisions and steps; `ai` import rows are kept as `json`).

**Tests actually run:** type check, lint, 274 unit tests in total (39 new for the assistant: provider adapters with a mocked `fetch`, price and limit logic, the context builder and its size budget, the system prompt, proposal parsing and rejection of forbidden fields, applying a step change while keeping resources, readings and ids, and the new-steps conversion), SQL tests 06 to 11 (11 covers second-account isolation, immutable usage and messages, the proposal and mode guards, the spend function and spend surviving a project delete; run twice), a production build, and browser runs on the local stack with the test provider: off by default, settings, Ask, Suggest (Apply stays disabled), preview, Apply, Undo, an out-of-date proposal, reject, new steps with undo, a $0.00 limit blocking a request, a provider with no key, the per-project switch, closing with the button and Escape, 375 px layout, and a second server with `BUILDLAB_AI` unset showing no trace of the assistant.

**Not tested, honestly:** the real Anthropic and OpenAI services were never called (no keys here). The two adapters are covered only by unit tests against a mocked `fetch`, written from the providers' documented request and response shapes. The default model names (`claude-sonnet-4-5`, `gpt-4o`) and the default prices must be checked against the providers' current lists before you rely on them. Nothing ran against the live Supabase project or Vercel.

**Not built in this first implementation:** analysing product links, screenshots or assembly photos; proposals that change code files, wiring or the parts list; streaming answers (the panel waits for the whole answer); hardware compatibility and cost-reduction beyond what the assistant can say in chat from the lists above; the panel in classic (V1) screens, which are deliberately untouched; token-level accuracy of the pre-call cost estimate; a conversation list screen outside the panel.

**Known limitations:** the assistant's text is shown as plain text (no formatting). Context is rebuilt on every message, so a long conversation re-sends the project each time (history is limited to the last 12 messages). A step conversation keeps its step even if you open another step. Apply and the marking of the proposal are two writes: if the second fails the step has still changed and the message says so; the step's history can undo it.

