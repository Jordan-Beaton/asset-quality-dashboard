# HSE Management Codex Handover

HSE should follow the same IMS rhythm as Quality: dashboard, internal tabs, approved Enshore dark-blue hero, KPI cards, shared filters, detail panels, report outputs, and central Action links. The HSE 3Rs green remains restricted to campaign content displayed with the approved 3Rs logo and is not a general HSE hero colour.

## Routes

- Dashboard: `app/hse/page.tsx`
- Calendar: `app/hse/calendar/page.tsx`
- AINM: `app/hse/ainm/page.tsx`
- AINM field: `app/hse/ainm/field/page.tsx`
- Observations: `app/hse/observations/page.tsx`
- Public observation route: `app/observe/page.tsx`
- PTW: `app/hse/ptw/page.tsx`
- Inspections: `app/hse/inspections/page.tsx`
- Inspection field: `app/hse/inspections/field/page.tsx`
- HSE Actions: `app/hse/actions/page.tsx`
- HSE Reports: `app/hse/reports/page.tsx`

## Current Status

- HSE module includes Dashboard, AINM, Inspections, Observations, PTW, Actions, Calendar, and Reports.
- Incidents, Risk Assessments, and Environmental tabs were removed from nav earlier.
- HSE Dashboard has graphics and a year filter.
- HSE Dashboard now follows the Quality command-view model with Overview, Analytics and Planning. The reporting year is integrated into the command bar, and the operational-pressure chart uses the shared high-contrast analytics treatment with visible values.
- HSE Actions are HSE-specific and link to central Action Management.
- HSE Actions and HSE Reports now include explicit create/edit permission guards on direct write paths, with primary write controls disabled for restricted users.
- HSE Actions register uses `table-layout: fixed` with the same column widths as Quality Actions (see `ACTION_MANAGEMENT_HANDOVER.md` — Register Table Layout) so it never requires horizontal scrolling regardless of row count; this was fixed after HSE's 213-row register made an existing auto-layout overflow bug visible.
- An AINM process guide now exists at `/guides?guide=ainm` (part of the multi-guide Process Guides hub — see `DOCUMENT_CONTROL_HANDOVER.md`), and a "Process Guides" nav entry was added to the HSE sidebar.

## AINM

- Uses internal tabs such as Dashboard, Register, Create, Import, and Reports.
- Supports Internal AINM and External AINM distinction.
- Notification is mobile-friendly; Part 1 and Part 2 remain desktop-focused.
- Reports include Notification, Part 1, Part 2, and compiled PDF.
- Report outputs are stored and history is visible.
- Part 1 uses `Immediate Containment Action` terminology in the screen, Word report, and compiled PDF while retaining the existing database field for compatibility.
- Selecting `Other` in the Part 1 attachments checklist reveals a free-text description; the description persists without a schema change and appears in the Part 1 Word output.
- Part 1 and Part 2 include an inline central Action Management form with explicit Action Title, Description, Department, Accountable Person, Priority, and Target Date fields.
- Inline actions are linked to the selected AINM and use the explicitly selected Department; department is not inferred from the accountable person.
- Opening the full Action form from AINM preserves the AINM link and project context but leaves Action Title, Description, Department, and Accountable Person for manual entry.
- Part 2 Word and compiled PDF outputs include both legacy AINM tracker actions and linked central actions, with separate Action Title and Description columns and the central action target date.
- The compiled PDF mirrors the Word report more closely with labelled Part 1 and Part 2 subsections, including corrective actions/recommendations, findings, references, sign-off, and comments.
- Evidence rows, inline linked-action rows, and the Actions tab use compact layouts with small aligned row controls.
- Dashboard graphs were recently tidied.
- Internal and external AINM create/import/save/delete, evidence upload/delete, reviewer creation, and saved compiled PDF generation now have explicit page-level create/edit permission guards with matching disabled controls.

## AINM Known Work

- AINM type dropdown should default to a grey `Select Type`, not `Incident Report`.
- Register should use the Show Filters pattern.
- Register should show Classification.
- Register should filter by Accident/Incident.
- Clicking a register item should scroll directly to the detail panel.
- Above register/filter/detail polish appears implemented in `app/hse/ainm/page.tsx`; verify on Vercel with real data before clearing this section completely.
- Verify inline action creation with each Department option, linked Action navigation, Part 1 `Other` text persistence, Part 1 Word output, Part 2 Word output, and the compiled PDF against real AINM records on Vercel.

## HSE Reports

- HSE Reports now use the shared Quality-style hero/context cards, live monthly HSE data, executive summary and next-month focus fields, saved reports table, search, Show/Hide Filters, year filter, Clear Filters, and row-level PDF/Edit/Delete actions.
- Saved report editing reads the stored report month/year snapshot when available, matching Quality Reports behavior for older saved periods.
- Executive summary and next-month focus appear in PDF output.
- Creating saved reports requires Create permission; editing/deleting saved reports requires Edit permission.
- Verify on Vercel with real saved HSE reports after deployment.

## Inspections

- Mobile-friendly inspection flow exists.
- ENS-HSEQ-FRM-044 Base and Site are completed well.
- ENS-HSEQ-FRM-041 Office is mostly done.
- FRM-046 Vessel Pre-Sail, FRM-042 Offshore, FRM-043 Mobilisation, and FRM-045 Dropped Objects were started/completed in one pass.
- PDF outputs now reserve header/footer space for generated tables and stamp the Enshore header, revision reference, and page numbers across completed and blank inspection PDFs.
- Verify generated PDFs on Vercel with longer checklist forms and evidence photos after deployment.
- Item evidence upload exists per checklist item.
- QR mobile flow exists.
- Create inspection, save/delete inspection, existing and staged evidence upload/delete/remove, and linked HSE Action creation shortcuts now use page-level create/edit permission guards with matching disabled controls.

## Observations

- Public QR route `/observe` requires no login.
- Landing asks Employee, Contractor, Client, Visitor, or Quick Fill.
- Wording changed to `Observation Card` and `Contact Details`.
- Register has Show Filters, detail panel, delete, and OBS-001 numbering.
- Observations link to Action Management.
- Public `/observe` submit handling is hardened so failed network/API paths leave the `Submitting` state; successful submissions show the submitted observation number.
- Public `/observe` supports multiple photographic/supporting attachments. Repeated file-picker or phone-camera selections accumulate in a client-side queue instead of replacing earlier photos; the queue shows every file, supports individual removal, and appends all files to the multipart submission. The API stores each successful upload as its own `hse_observation_evidence` record and uses collision-safe paths within a batch.
- Public `/observe` has a dedicated phone layout at `520px` and below: public AppShell padding is removed, page/card spacing is compact, reporter choices use two columns with `Quick Fill` full-width, all entry controls remain within the card, and the tested `390px` viewport has no horizontal overflow.
- Preserve the public Observation Card desktop layout. Do not restore the former desktop negative margins at phone widths and do not allow whole-IMS grid rules to collapse the reporter choices back to one oversized button per row.
- Secured HSE Observations review save/delete and central action generation controls now use page-level create/edit permission guards.
- The public Observation Card (`app/observe/page.tsx`) uses a **Project** dropdown instead of free text: Inch Cape: ENS24-011, Wadden Sea: ENS25-012, MOG2: ENS25-014, Baltic Power: ENS26-017, Blyth Base, External Office(s) (fixed in `src/lib/observationProjects.ts`). Signed-in IMS users also see a `+` button to add a project (name and optional number), stored in `public.hse_observation_projects`; anonymous QR submitters can only pick from the list. A separate free-text **Vessel / Worksite** field (`hse_observations.vessel_worksite`) suggests earlier entries (merged by spelling, those used with the chosen project first). Both are served by `app/api/hse-observations/options/route.ts` (GET public, POST sign-in required; the route is exempted in `src/lib/supabase/middleware.ts`). The register shows Vessel / Worksite as a column and in the detail view. One-off setup: `scripts/sql/hse_observation_projects_vessel.sql` must be run in Supabase; until then the form still works (vessel is folded into the location) and the `+` button stays hidden. Observations created before this change keep their original free-text project.
- The Observation Register has a Project filter and an `Export PDF` button (`src/lib/observationReportPdf.ts`). The PDF is a landscape A4 report of exactly the rows the register is showing (all matching rows, not only the visible ones), with the filters used, a count strip, rows grouped by project (or type, risk, or none) and ordered newest, oldest or highest risk first, and per row the number, date, type, location, risk, status, title and full description. Optional lines under each description: immediate action, suggested action, assigned to, close-out notes. Photos and reporter details are deliberately excluded. It is generated in the browser with jsPDF and downloaded; nothing is stored or emailed.
- **Client Report** (single observation plus its linked actions): the record screen in `app/hse/observations/page.tsx` shows a `Client Report` button once at least one action is linked. It opens `src/components/ClientReportPanel.tsx`, which loads action evidence (`evidence_files` where `record_type = 'ACTION'`, bucket `quality-evidence`) and the observation's own evidence, then creates a PDF (`src/lib/clientReportPdf.ts`, jsPDF) or Word file (`src/lib/clientReportWord.ts`, docx) in the browser. `src/lib/clientReport.ts` is the pure model (Interim while any action is open, Final when all are closed and there is at least one; evidence gaps; short summaries) and is covered by `scripts/tests/clientreport.test.mts`. `src/lib/clientReportDiagram.ts` draws the observation-to-actions picture on a canvas for both files; `src/lib/clientReportImages.ts` shrinks photos to 1100 px JPEG first so the file stays emailable. Only JPEG and PNG are embedded; other files are listed by name. Internal review and close-out notes are deliberately left out. Nothing is stored or emailed.
- Optional `hse_observations.key_message` (one line, shown on page 1 of the client report). Run `scripts/sql/hse_observation_key_message.sql` once in Supabase. The Close-out step only shows and saves the field once the column exists (the record then carries the key), so the screen works before the SQL is run.
- Not yet checked: the Word version opened in Word itself (it was generated and structurally checked only), and a report with real photos.

- **Editing raised observations** (21 Dec 2026): the Card step has an `Edit details` button for anyone with HSE edit access (`canEditObservation`, so all HSE Full users). Editable: project, vessel/worksite, location, date, time, type, risk, title, observation, immediate and suggested action (`EDITABLE_OBSERVATION_FIELDS` in `src/lib/observationEdits.ts`; reporter details and status are not editable here), plus adding photos or files (compressed like the public form, stored as `hse_observation_evidence`). A reason is required. Every save writes a row to `hse_observation_edits` (`scripts/sql/hse_observation_edits.sql`: who, when, reason, before/after JSON, added file names; insert and select policies only, so the history is permanent). The page writes the history row inside the save and puts the old values back if it fails (`saveObservationEdit` in `app/hse/observations/page.tsx`). Editing is only offered once that table exists. The submitter (matched by name to an active People record with an email, and not the editor) gets an `edited` email through `/api/notify-assignment` listing the changes and reason. UI in `src/components/ObservationEditPanel.tsx`; tests in `scripts/tests/observationedits.test.mts`. Delete Observation is unchanged: still open to anyone with HSE edit access.

### Observation QA still required

- Submit a real card from a physical phone on Vercel, adding at least two photographs one at a time through the camera/file picker.
- Confirm the success state returns the OBS number and does not remain on `Submitting`.
- Confirm the record and every queued evidence file appear in the secured Observation Register and each file opens correctly.
- Create a linked central Action and verify its source chip and return path.

## PTW

- PTW module exists but is parked/work in progress.
- Word/PDF output styling was being iterated.
- Section 1/3 checkbox layouts were under refinement.
- Do not spend more time on PTW unless asked.
