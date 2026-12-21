# BuildLab

Workshop project management: projects, cut lists (mm and inch kept separate), hardware, 3D print checklists, build steps, plus an
electronics inventory with manual testing. Next.js (App Router) + Supabase + Vercel.

## Status

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Foundation: auth, shell, dashboard, create / two-step soft delete, settings, theme | built |
| 2 | Project tracking: summary progress, hardware checklist, cut list (mm and in, per-unit tiles, By Group / By Size), build steps with phases, search | built (no new SQL needed) |
| 3 | Print checklist, file uploads, plan PDFs, drawing viewer, 640 px image copies, project photo | built (no new SQL; needs the `project-files` bucket from migration 0003) |
| 4 | Electronics inventory: components, locations, audited stock movements, files with provenance, CSV import/export, QR labels | built (no new SQL; needs the `component-files` bucket from 0003) |
| 5 | Manual test bench (versioned procedures, manual runs, per-unit tracking), Test History with CSV export, calculator, mm/inch converter | built (no new SQL) |
| W1–W2 | Workshop-instrument design system and the project Workbench (split work surface / inspector / checklist) | built (no new SQL) |
| W3 | 3D model in the Workbench: board / box / cylinder pieces in mm, cut list from the model, CSV and print cut sheet, STL export into the Print Checklist, draft build steps, printable instructions | built; **needs migration 0004** before the new buttons work |
| D1 | **3D Designs** tool (Tools sidebar): separate from projects. 2D vector sketch (lines, arcs, rectangle, circle, polygon, exact mm values) then extrude; box / cylinder / cone / sphere; move, rotate, scale; union, subtract, intersect; attach to a project and send printed parts to its Print Checklist; export STL, 3MF, OBJ, SVG, DXF | built and tested locally; **needs migration 0005** |
| D2 | **3D editor redesign**: canvas-first layout (rail: Sketch / Add Part / Items; Items and Properties drawers; mm/in and snap bar), typed size labels on the part, resize handles, move and turn gizmos (one undo per drag), Board-first Add Part, sketch planes (Top / Front / Right), KEEP / CUT combine with failed-combine protection, Wood / 3D print / Reference per body, a Make dialog (STL, cut list CSV, project cut list, Print Checklist) | built and tested locally; **needs migration 0006** for "Update the project cut list" |
| E1 | **Electronics Projects** (Electronics sidebar): project code (ELEC-001…), platform, firmware, difficulty, status; the ESPHome Vacuum Center template with its 8 experiments and 10 completion criteria as check-off lists; components needed from inventory with owned vs to-buy; tabs you can switch on or off; linked from the normal project page for build steps, files and the cut list | built and tested locally; **needs migration 0007** |
| E2 | **GPIO Manager, phase 1** (GPIO tab in each electronics project): pick the board, interactive pin diagram, what each pin can do and its restrictions, connections table, assign / draft / acknowledge warnings, validation, wired / ready / passed / failed / retest status, pin test results, ELEC-001 connection list | built and tested locally; **needs migration 0008** |
| E3 | **Guided setup** in the GPIO tab: pick a part (push button, limit switch, LED, illuminated button, HC-SR04, I2C device, motor driver) and get recommended pins with reasons, a wiring diagram, numbered wiring steps, ESPHome YAML and test steps; asks instead of guessing when a fact is missing | built and tested locally; no new SQL (uses migration 0008) |
| C1 | **Cut list optimizer, linear lumber** (Optimize cuts link on the project's Cut List): your stock library, saw kerf and end trim, board layouts drawn to scale, pricing (piece, board foot, linear foot, linear inch, square foot, package), owned stock counted as value not cash, saved plans, approval, purchasing list with actual costs and CSV, cutting checklist, hardware prices | built and tested locally; **needs migration 0009** |
| S1 | **Smart Workbench, foundation** (Electronics Projects > New > Smart Workbench): one project with 8 modules imported from the One-Dial Workbench guide, 12 sections per module, a master hardware list that counts shared parts once, a 10-phase build sequence with dependencies, a review list of missing or conflicting facts, firmware versions | built and tested locally; **needs migration 0010** |
| S2 | **Update specs: Dust Collection, revision 2** (`dust-selector-uno-v2`; "Update specs" link on a project named Dust Collection): one Uno R3 drives the NEMA 17 selector and the 28BYJ-48 button presser. Preview, then apply; safe to repeat; your edits stay. Test results (Pending / Pass / Fail / Blocked), pack sizes, in-cart status, archived earlier plans. **Needs migration 0011.** No firmware, simulator or touchscreen code yet. | built |
| 6 | Project / electronics integration | partly built (E1, E2, E3) |
| 7 | Automated test bench | later |

Plan-PDF extraction for **Sourced** projects is not implemented. Sourced projects are created empty.

## Project workspace (Phase 2)

- **Cut list** is the workbench cut list: every piece has a quantity and labelled dimensions; mm and in are separate boxes and never converted.
  Inches accept a decimal (23.625) or a fraction (23 5/8). Each unit is its own tile; By Group and By Size views; Print button.
- **Progress** counts each cut unit, hardware line (when marked ready), print part and build step as one item. See `src/lib/progress.ts`.
- **Search** on the Projects page matches project names and descriptions plus cut piece, hardware and step names.
- Tested end to end on a local stack (Postgres with the migrations + PostgREST) with Playwright: add/edit/delete, tiles, reorder, search, no overflow at 375 px.

## Files and print checklist (Phase 3)

- Files upload from the browser straight into the private `project-files` bucket under `{user id}/{project id}/`; a server action then checks the
  object exists and writes the database row, so a file is only shown once it is really saved. Max 50 MB each.
- Images keep the untouched original and also get a display copy (max 640 px long side, JPEG) used for previews, the project card and header photo.
  The viewer opens the original (fit / actual size). PDFs open in the browser's PDF viewer.
- The Print Checklist section appears only when the project has a 3D printing assembly. Each part: quantity, material, infill, supports,
  orientation, notes, optional links to cut pieces, printed check-off, and any number of files (STL, 3MF, STEP, G-code, OBJ, ZIP) or links.
- Deleting a file or part removes its stored objects. Deleting a whole project is a soft delete (see docs/DELETION.md).
- Not yet: attaching a drawing/photo to an individual cut piece or build step (planned for Phase 6 polish).

## Electronics inventory (Phase 4)

- Works with zero projects. Nothing is pre-filled except the standard category names (and the app offers to add them if your account has none).
- Stock: `quantity_on_hand` is changed only by recorded movements (starting stock, added, used, count correction). The database rejects direct edits,
  refuses to go below zero, and the history cannot be edited or deleted. After each change the app re-reads the stored count before saying it saved.
- "Delete" for components is **Archive** (two confirmations, restorable) so stock and test history are never lost.
- Electrical details and specs are only what you type. Each is shown as **Unverified** unless you tick that you checked it against documentation;
  files and links carry the same verified flag plus source, variant and (for wiring) target board.
- CSV: export components or the full movement history; import up to 200 rows (preview first, duplicates and bad rows reported and skipped, missing
  categories and locations created). An optional `link_url` column (http/https only) saves an unverified "Product listing" link on each component; if any link fails to save, the whole import is rolled back. Cells starting with = + - @ are neutralised on export.
- QR labels for components and locations encode `/q/{token}`; scanning while signed in opens the item.
- Not yet: per-unit tracking screens, test procedures and the manual test bench (Phase 5), project reservations and consumption (Phase 6).

## Test bench, history and tools (Phase 5)

- **Procedures** are versioned. Editing never changes an old version: it adds version N+1, and every run keeps a snapshot of the criteria it was judged against.
  Procedures start Unverified and manual only (the database also refuses to mark an unverified version as automatable). Nothing is pre-loaded.
- **Manual runs:** tick every step, enter readings against the documented range, then record Passed, Failed or Inconclusive. Passed is refused unless every step is
  ticked, every required reading is entered and no reading is outside its range. The server re-reads the procedure version; the browser's copy of the ranges is never trusted.
- **Test History** is append-only: runs, readings and procedure versions have no update or delete policy. Each row says Manual or Automated. Older failures stay when a later run passes.
  Export runs and readings as CSV.
- Components tracked unit by unit get a Units panel; a run must name the unit, and retired units cannot be tested.
- **Calculator** and **mm / inch converter** run in the browser only. The converter shows results on its own page and never writes into another mm or inch field.

## Workshop design system and project Workbench (workspace spec, phases 1–2)

- **Design system:** `src/app/workspace.css` and `src/components/workspace/` (WorkspaceHeader, VisualWorkbench, ContextInspector, ConnectionStatus, ComponentTile,
  ChecklistStrip, ProgressCounter, ReferenceViewer, MeasurementRow, SafetyCallout, ConfirmActionDialog). Everything is scoped under a `.ws` class, so no other page changes.
  Status is always an icon plus a word, numbers use tabular figures, and focus, reduced motion and light/dark are handled.
- **Workbench:** `/projects/{id}/workbench`, linked from the project page. Reference photo or drawing on the left (zoom, pan, fit, 1:1, keyboard), inspector on the right,
  checklist strip along the bottom. Mark a hardware line ready or a build step done; the save is confirmed by the server before it is shown.
  Under 1100 px the inspector stacks below the work surface and the checklist scrolls sideways inside its own box.
- The connection row always reads "No device connected" until the automated bench exists. Nothing on this page controls hardware.
- The work surface shows reference photos only. It is not a verified wiring or pin map. No board or circuit data exists yet.
- Not built yet: board viewer, circuit builder, project parts list (reservations), automated bench.

## 3D model in the Workbench (workspace spec, phase 3)

A simple 3D editor added to the Workbench (`3D Model` and `Reference` views on the work surface). The model is a list of **pieces**: a board/box (length, width,
thickness) or a cylinder (diameter, length). Each piece has a name, a fabrication method (wood, 3D printed, reference), a material and, for wood, an optional group.

- **Units.** The model is stored in millimetres. Inches shown beside a model field are read-only. The cut list keeps its own independent mm and in boxes, and
  nothing here converts between them: a generated row fills mm and leaves inches blank, and an inch value you typed is never changed.
- **Board sizes are the piece's own.** Length, width and thickness are kept as typed, so turning a board in the scene never changes the cut size.
- **Update Cut List from Model** previews rows to add or change, then applies them. Identical pieces (same name, material, group, size) become one row with a
  quantity and one completion tile per physical piece. Rows are linked by a stable `model_key`, so repeat runs change nothing. Rows you added by hand are untouched,
  a name or material you edited is kept, and a checked-off piece whose size changed is flagged for review. A deleted piece flags its row instead of deleting it.
- **Export Cut List CSV** (`/projects/{id}/cut-list/export`) has separate `(mm)` and `(in)` columns. **Print cut sheet** (`/projects/{id}/cut-sheet`) is a print page,
  by group or by size. There is no sheet nesting.
- **STL.** Export one printed piece, or all printable parts as one zip. Each STL is a closed mesh in true millimetres with its minimum corner at the origin,
  independent of where the piece sits in the model. Boards and reference pieces are never exported. Pieces that cannot be exported are listed by name.
  **Send printable parts to Print Checklist** creates or updates a print part (material, infill, supports and orientation stay yours) and attaches the generated STL;
  a changed size replaces the file instead of adding another.
- **Create Draft Build Steps** (Workbench Outputs and the Build Steps section) drafts Prepare / Cut / Print / Dry fit / Assemble steps from what the project already
  contains, lets you untick or retitle them, and adds them after your existing steps. Missing specs are left as `________`. **Print Build Instructions**
  (`/projects/{id}/instructions`) is a printable page: phases, numbered steps, hardware, cut list and print list.
- **Saving.** The model autosaves with a revision check, so an older screen cannot overwrite a newer one. The header and a Retry button show saving, saved and failed.
- **Database.** Migration `0004_model_workbench.sql` (additive): `project_models` with owner RLS, link columns on cut list rows and print parts, `model_hash` on
  print files, and `draft_key` on phases and steps. Projects without a model, and the project page itself, work before 0004 is run; the new buttons say what is missing.
- Code: `src/lib/model/` (geometry, STL, planning, draft steps, CSV, zip), `src/components/model/`, `src/app/(app)/projects/[id]/model-actions.ts`.
  Unit tests: `npm test` (Vitest).

## 3D editor redesign (design phase D2)

- Open a design and the sidebar folds away; the header has Back to 3D Designs, the name, save status, Undo, Redo, Properties and Make.
- Size labels on the part are typed in the display unit (mm or in, fractions like 3/4 accepted). Geometry is always stored in mm. Changing thickness never changes length or width.
- Every body has a fabrication method: Wood (cut list), 3D print (Print Checklist) or Reference. Wood sizes are measured along the part's own axes, so turning a board never changes its cut dimensions.
- Make > Update the project cut list adds Wood bodies to the attached project's cut list (migration 0006). Rows you edited by hand are kept; rows whose body was removed are flagged, never deleted.
- Geometry engine changes: only `BodyEval.localMin` was added. No manifold changes.

## Electronics Projects (electronics phase E1)

- Electronics > Electronics Projects lists them. New project: blank, or the ESPHome Vacuum Center template (ELEC-001) with 8 experiments and 10 completion criteria. Expected results are left empty on purpose.
- Each project has Components (needed vs on hand, with what to buy), Experiments (step check-off, status, expected and actual result, notes), Completion criteria (check-off) and Details. Any tab can be switched off under Details.
- Experiments are stored per project (`project_experiments`), not as Test Bench runs, because Test Bench runs belong to one inventory component.
- Stock is not reserved or deducted yet. Needs migration 0007; before it runs the page says so.

## GPIO Manager, phase 1 (electronics phase E2)

- GPIO tab in each electronics project (between Experiments and Completion criteria). Pick a board first, then tap pins on the diagram to see what each can do.
- **Board library** is in code (`src/lib/gpio/`): each board lists its sources and check date. Boards whose pin tables were read from the manufacturer's document are marked verified (ESP32-DevKitC V4, ESP32-S3-DevKitC-1, ESP32-C3-DevKitM-1, ESP32-C6-DevKitC-1). Generic 30/38-pin ESP32, NodeMCU, Uno, Nano, Pico and custom boards are shown as unverified, with what is and is not confirmed.
- **Checks** (advice only): blocked = missing pin, flash pins, output on an input-only pin, unsupported function, shared pin (except one I2C bus), 5 V signal on a 3.3 V board, motor signal with no boot state. Warnings = strapping, USB, PSRAM, ADC2 with Wi-Fi, onboard parts, no internal pull, motor driver reminders. A warning can be accepted with a written reason.
- Status per connection: not assigned, assigned, wired, ready for testing, passed, failed, retest required. Changing a pin after a test sets Retest required, keeps the old result, and flags a linked passed experiment for retest. Test results are append-only.
- ELEC-001: "Add the ELEC-001 connection list" adds the specification's connections without pins. Final pins stay pending until the board, actuator and driver are chosen.
- Not built yet (later phases): power rails and power documentation, configuration versions, YAML import and export, whole-project ESPHome files, exports, pin test photos.
- Needs migration 0008.

### Guided setup (E3)

- **Guided setup** button in the GPIO tab, and **Guide me** on any connection that has no pin yet (for example the ELEC-001 list). Five steps: choose a part, about your part, pick pins, wire it, ESPHome config and test.
- Parts live in `src/lib/gpio/parts.ts`; the pin recommender is `src/lib/gpio/recommend.ts` and uses the same rules that validate a saved connection, so a recommended pin never fails to save. Each pin shows why it was chosen, what to watch out for, other pins that work, and the pins ruled out with the reason (advanced, on request).
- **It asks instead of guessing.** HC-SR04 needs the variant (the classic echo is 5 V and gets a 1 kΩ / 2 kΩ divider on a 3.3 V board). An I2C device needs model, address, supply voltage, data-line voltage and whether it has pull-ups. A motor driver needs its model, input logic level, the actuator's voltage and current, and a maximum run time. A 5 V or 12 V part that a pin cannot drive stops with the reason; no transistor, level shifter or driver part is ever chosen for you.
- **Motor safety is always shown**: a GPIO only signals, never powers the actuator; inputs low at boot; interlock and run-time limit in the YAML; a power cut that does not depend on software; a software button is not an emergency stop. Saving needs two datasheet confirmations.
- **LED resistor** is worked out from the forward voltage and current you type and rounded up to the next standard (E24) value.
- **ESPHome YAML** is a snippet for the part (not a whole file). Keys used were checked against esphome.io: gpio binary sensor (`pin`, `mode`, `inverted`, `delayed_on`), gpio switch (`interlock`, `interlock_wait_time`), ultrasonic (`trigger_pin`, `echo_pin`, `update_interval`), I2C (`sda`, `scl`, `scan`, `id`) and ledc output. `restore_mode` values and the starter-file layout were not confirmed from the page text, so no starter file is generated. ESPHome does not run on Arduino Uno or Nano, so those boards get wiring only.
- Sources per part are listed under the YAML. HC-SR04 numbers: classic 5 V supply, about 15 mA, 10 µs trigger, 5 V echo (Mischianti). The HC-SR04P is listed as 3–5.5 V; its echo level and current were not stated on the page I read, so the wizard says so.
- Distances are shown in mm and in. ESPHome reports the ultrasonic sensor in metres, and the test steps say so.
- Not part of the wizard: transistor, MOSFET, relay or level-shifter parts; position feedback for the actuator (type still undecided); analog sensors; stepper motors; SPI parts.

## Cut list optimizer, linear lumber (phase C1)

- Open **Optimize cuts** in a project's Cut List (`/projects/<id>/optimizer`). Tabs: Plan, Stock, Saved plans, Purchasing, Cutting. Needs migration 0009 (it also adds an optional `unit_price` to hardware items; until it is run, hardware works as before and a price is refused with a message that says what to run).
- **Units.** The cut list keeps mm and in as two separate typed values. The optimizer reads the mm value, or the inch value converted with exactly 25.4 when only inches were typed, and does that inside its own calculation only. It never writes back into the cut list. If both are typed and disagree by more than 0.5 mm it says so and uses mm. Everything it shows is in mm and in. Saw kerf, end trim and the smallest offcut have linked mm and in boxes.
- **Stock** is your own library (shared by all your projects): material (must match the cut list's Material text, ignoring case and spacing), thickness, width and length as typed, owned or to buy, quantity (blank = as many as you can buy), how it is priced, price (blank = not known), package size, minimum purchase, shipping, tax %, discount %, optional billing thickness for board feet.
- **Matching.** A part uses stock whose material text matches and whose width and thickness are within 0.3 mm (blank on either side counts as a match). A part with no length is listed as "needs a size"; no material or no matching stock is listed with the reason. Nothing is guessed.
- **Cutting.** Each saw cut takes the kerf; each end loses the end trim. Several packing strategies are tried (best fit, first fit, cost-aware, longest-first, owned-first, plus 36 seeded reshuffles under 800 pieces), the least-full board is emptied into the others where possible, and each board is moved to cheaper stock when it still fits. The best plan for each goal (cost, waste, fewest boards, use inventory) is shown. This is a heuristic. Only one label is a proof: "fewest boards possible" appears when the board count equals the length lower bound for a single material group. It says nothing about cost. Limit 5,000 pieces per run.
- **Pricing.** Equivalent prices are shown only when the sizes needed are known. Packages round up to whole packages and honour the minimum purchase; tax applies to material after discount (not shipping); shipping is added once per stock line. Owned stock costs no cash and is shown as value. Hardware cash is (needed − on hand) × price each. A missing price or size makes a plan "partial" and shows a + rather than a guess. Prices use a $ sign; one currency, no conversion.
- **Checks.** Every plan is checked before it is shown and again on the server before it is saved: every piece placed exactly once, no overlap, kerf and trim included, stock quantity, material and size match, and the cost adds up. A saved plan stores the inputs it was made from; if the cut list, stock, prices or settings change it is marked **Outdated** and cannot be approved. Only one plan is approved per project; approving another replaces it (the old one is kept as Replaced).
- **Purchasing** is created on approval. The estimate is kept as planned; only status and actual cost change. Download as CSV. **Cutting** is a checklist per board, saved on the plan.
- Code: `src/lib/optimizer/` (pure; tested by `tests/unit/optimizer.test.ts`), `src/lib/server/optimizer-data.ts`, `src/app/(app)/projects/[id]/optimizer/`, `src/components/optimizer/`. SQL test: `supabase/tests/07_cut_optimizer.sql`.
- Not built yet: sheet goods, hardwood and glue-ups, offcut inventory, scenarios, a standalone Tools entry, 3D-model sizing, PDF/SVG exports and labels. Plans run in the browser (no Web Worker), and there is no existing project cost calculator, so the cost summary is minimal: material, hardware, owned value.

## Smart Workbench, foundation (phase S1)

- **Create it:** Electronics > Electronics Projects > New > "Smart Workbench (8 modules, imported from the One-Dial guide)". It makes one normal BuildLab project (so Files, Cut list, Print checklist, Build steps and the Workbench all still work) plus an electronics project with `template = smart-workbench`. If anything fails part-way the new project is removed. Needs migration `0010_smart_workbench.sql` (additive, safe to re-run); before it is run the pages say so.
- **Modules** (`/projects/<id>/modules`): Main Controller, Rotary Display, Vacuum Controller, Dust Collection, Table Saw Lift, Shaper Lift, Sander Lift, Cabinet. Each has 12 sections (`?tab=`): overview and progress, hardware and shopping list, assembly steps, wiring diagram, GPIO, firmware, 3D-printable parts, measurements and calibration, testing checklist, troubleshooting, photos and reference files, notes and revisions. Assembly steps, printed parts and GPIO rows are the existing tables with a nullable `module_id` tag, so the existing tabs still show them.
- **Wiring diagram** is drawn from the connection and pin tables (reusing the GPIO `WiringDiagram`). It shows signal pins only, not power or ground, and there is no free-form editor. Connections with no pin yet are listed, not drawn.
- **Master hardware list** (`/projects/<id>/hardware`, tables `bom_parts` and `bom_allocations`; `project_components` already existed): a part marked *shared* is counted once at the largest single module's need; a *per module* part is the sum. Cash needed = unit price x max(0, required - owned). Parts with no price are left out of totals and counted. Nothing is priced or marked verified by the import.
- **Build sequence** (`/projects/<id>/sequence`): 10 phases, 47 checkable steps (the existing `build_steps`), dependencies (a loop is refused) and completion criteria. The criteria quote the guide where it has them; otherwise they say "Not stated in the guide. To be defined." Dependencies are a proposal and can be edited.
- **Review list** (`/projects/<id>/review`): every missing, conflicting or assumed fact from the guide, with Resolve / Reopen. Examples: no prices or owned quantities were in the PDF; the actuator spec gives 64 N at 15 mm/s and 32 N at 30 mm/s; the guide's dust module is a sliding hose selector, not a blast gate; cabinet, shaper and sander dimensions are not given; lift pins are not chosen.
- **Measurements and calibration** keep mm and in as separate typed values (the cut list rule); the other unit is shown beside it using exactly 25.4. The lift calculator reproduces the guide's saw example (36 in bench, 0.75 in cover, 8.98 in base to surface, 11.65 in transport, 1 in clearance, 6 in stroke gives 27.02 raised, 22.60 highest stored, 4.42 min travel, 2.58 in room above the stored saw).
- **Firmware** (`/projects/<id>/firmware/<configId>` downloads `<name>-v<N>.<ext>`): configs are append-only versions; saving identical text is refused. The seeded `Servo-Bench-Test.yaml` is **rebuilt from the description, not the original file**: paste the original as a new version.
- **Local control rule (live dashboard, plan only).** Keep physical movement locally controlled, with independent hardware safety interlocks. The workbench must remain functional without internet, Supabase or BuildLab connectivity. BuildLab only records and displays; nothing here controls hardware.
- **Cut list:** the Cabinet module links to the Workbench and Optimize cuts, and the removable panels are a cut item flagged for review.
- Code: `src/lib/modules/` (pure; `tests/unit/modules.test.ts`), `src/lib/server/modules-*.ts`, `src/app/(app)/electronics/projects/workshop-actions.ts`, `src/app/(app)/projects/[id]/{modules,hardware,sequence,review,firmware}/`, `src/components/modules/`. SQL test: `supabase/tests/08_smart_workbench.sql`.
- Not built yet (later patches): the electronics planner (cross-module pin conflict check, voltage warnings, power-load calculator, wire colours, reserved pins), full firmware management (combined config, calibration values, test results, error logs), file uploads per module (use links and the project Files panel for now), the live dashboard, feeding the master list into hardware items and the optimizer purchasing list, power and ground in the wiring diagram.

## Update specs: Dust Collection revision 2 (phase S2)

- **Where:** open the Dust Collection project and use **Update specs** (or `/projects/<id>/updates/dust-selector-uno-v2`). It shows what it will do, lets you un-tick any guess, and only then writes. It runs as you, with your permissions. It cannot start any equipment.
- **Safe to repeat.** Every record it writes carries a revision key (`dust-selector-uno-v2:...`) and a fingerprint. A repeat run finds the same records, changes nothing that is already current, and leaves anything you edited alone ("Your edit kept"). Rows you already had (matched by name) are filled where blank and never overwritten; a part you priced keeps its price and owned count.
- **What it sets up:** a shared "Selector and presser" module; 21 parts (only the Uno R3, NEMA 17 and 28BYJ-48 are marked owned; nothing is priced; every spec is Provisional; the MG90S is an optional fallback and is held); the earlier plans (rotary dial, Mega, ESPHome controller, purchased actuator, DC motor / H-bridge, potentiometer, magnet sensors, rod kit, printed stage base, servo, duplicate 42CH board) are **archived**, not deleted, and left out of every total; Router and General Hose stay inactive; seven build stages with steps and dependencies; 56 checks, all **Pending**; measurements (80 / 160 / 200 mm, route coordinates, 200 pulses per mm, 16,000 pulses per 80 mm) stored as assumptions with measured fields empty; 11 printed parts; the selector cut-list assembly (needs review, no dimensions); the Uno pin map (D2 to D13, A0 to A3) as a draft; a review list.
- **Test results:** each check can be Pending, Pass, Fail or Blocked with what you observed, operator, date, firmware version and an evidence link. Ticking a check still means Pass.
- **Hardware list:** pack size and packs to buy (price stays per unit, nothing is invented), measured fit, "In cart (not confirmed)" status, a "Superseded parts" list with Restore. Held parts count toward cost but not cash still needed.
- **Not built:** Uno and ESP32 firmware, simulator, touchscreen preview, bench-test report, the revised input-test sketch (D5, D6, A0). The existing DustPorts.ino is not in this repo and is untouched. Existing pin assignments are flagged for review, not changed.
- **Local control rule:** BuildLab documents and stores measurements. Machine operation runs locally and offline; there are no web motion controls or remote starts.
- Code: `src/lib/updates/` (`reconcile.ts` engine, `dust-selector-v2.ts` data), `src/lib/server/dust-update.ts`, `src/app/(app)/projects/[id]/updates/`, `src/components/updates/`. SQL: `supabase/migrations/0011_project_updates.sql`, test `supabase/tests/09_project_updates.sql`, unit tests `tests/unit/updates.test.ts`.

## 3D Designs tool (design phase D1)

- Sidebar: Tools, 3D Designs (`/tools/designs`). Designs are saved per account, not tied to a project, and open on any device. A design can be attached to one project.
- Geometry is computed in the browser by `manifold-3d` (WASM). `scripts/copy-manifold.mjs` copies `manifold.js` and `manifold.wasm` into `public/manifold/` on `npm install`, `dev` and `build` (the copies are gitignored). Vercel's build runs `npm install`, so nothing extra is needed there.
- Sketch: lines with optional arc segments (end point, then a point on the arc), rectangle, circle, polygon, holes. Type exact mm values or click. Extrude height in mm.
- Transform: move (X, Y, Z mm), rotate (typed degrees or ±15 / ±90 buttons), scale (size in mm, factor, keep proportions). Combine ticked bodies with Union, Subtract (first ticked minus the others) or Intersect; Release returns the pieces.
- Export: STL (closed solids only, bed corner at the origin), 3MF, OBJ, SVG and DXF outlines (top view, and the exact sketch with true arcs and circles). Everything is millimetres. Inches are shown read-only next to mm.
- Print Checklist hand-off: mark a body "Printed part", attach the design to a project, press Send to Print Checklist. Repeat sends only change what changed; names and quantities you edited by hand are kept; parts no longer printed in the design are flagged with a note and never deleted.
- Database: migration `0005_designs.sql` (additive, safe to re-run): `designs` with owner RLS, and `design_*` link columns on `print_parts`. Tests: `supabase/tests/03_designs.sql`. Before 0005 is run, the tool shows what is missing and everything else keeps working.
- Code: `src/lib/design/` (document model, sketch maths, engine, operations, exporters), `src/components/design/`, `src/app/(app)/tools/designs/`. Unit tests: `npm test`.

## Hosting

Live: https://buildlab-phi.vercel.app (Vercel project `buildlab`, deploys from `main` on GitHub). Database and auth: Supabase.

## Setup

1. Create a Supabase project. Run `supabase/migrations/0001`, `0002`, `0003`, `0004` in order (SQL editor or `supabase db push`).
2. `cp .env.local.example .env.local` and fill in the project URL and publishable key.
3. `npm install && npm run dev`, open http://localhost:3000, create an account.
4. Deploy: import the repo in Vercel and set the same two environment variables.

## Database tests

`supabase/tests/` runs the migrations against plain Postgres with a small Supabase stub (never apply the stub to a real project):
`00_supabase_stub.sql`, then the migrations, then `01_behavior.sql`, `02_*.sql`, `03_designs.sql`, `04_design_cut_list.sql`, `05_electronics_projects.sql`, `06_gpio_manager.sql`, `07_cut_optimizer.sql`, `08_smart_workbench.sql` and `09_project_updates.sql`. Unit tests (`npm test`) cover the GPIO rules and the guided setup (`tests/unit/gpio.test.ts`, `tests/unit/guided.test.ts`) and the optimizer (`tests/unit/optimizer.test.ts`).

## Deleting data

See `docs/DELETION.md`.

<!-- deploy check: 2026-10-18T02:29:40Z -->
<!-- deploy check 2: 2026-10-18T02:34:23Z -->
<!-- deploy check 2: 2026-10-18T02:53:21Z -->

## BuildLab 2.0 (preview, branch `buildlab-2.0`)

2.0 runs beside classic BuildLab in the same app, repository, database and Vercel project. It is off unless you turn it on. Full notes, the backup plan and the test list are in `docs/buildlab-v2.md`.

| Variable | Effect |
|---|---|
| `BUILDLAB_V2=on` | Enables `/v2`. Off: every `/v2` address is a 404 and classic is unchanged. Needs migration 0012. |
| `BUILDLAB_V2_WRITE_HOST=<host>` | By default 2.0 saves only to a local database. Set this to your Supabase host to let a preview save to it. |
| `BUILDLAB_AI=on` | Shows the Build Assistant (Milestone 1.5). Needs migration 0013 and an API key below. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Provider keys. Server only, never shown or stored in the database. |
| `BUILDLAB_AI_MODEL_ANTHROPIC`, `BUILDLAB_AI_MODEL_OPENAI`, `BUILDLAB_AI_PRICES` | Optional model and price overrides. |
| `BUILDLAB_AI_MOCK=on` | Local testing only: a built-in fake provider. |

Run it locally: `BUILDLAB_V2=on npm run dev`, then open `/v2`. Migrations 0012 and 0013 are additive; roll back with `supabase/rollbacks/`.
