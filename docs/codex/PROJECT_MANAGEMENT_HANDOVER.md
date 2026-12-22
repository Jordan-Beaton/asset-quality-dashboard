# Project Management Handover

## Status

In Progress. The Wadden Sea workspace is implemented and live, with production workflow QA still required.

## Architecture

Projects share a common feature set driven by a central registry at `src/lib/projectRegistry.ts`. Adding a new project requires only adding an entry there — all shared pages route dynamically under `app/projects/[projectKey]/`.

- **Registry**: `src/lib/projectRegistry.ts` — defines label, NOI sequence floor, scope options, and which tabs to show per project.
- **Shared nav**: `src/components/ProjectWorkspaceNav.tsx`
- **Shared pages**: `ItpTrackerPage`, `NoiTrackerPage`, `NoiCreatorPage`, `ItpSignOffPage` in `src/components/`
- **Dynamic routes**: `app/projects/[projectKey]/itp/`, `noi/`, `noi/create/`, `itp-sign-off/`
- **Project-specific**: dashboards (`app/projects/{key}/page.tsx`) and reports (`app/projects/{key}/reports/`) remain bespoke static routes.

## Workspace Structure (Wadden Sea example)

- Entry route: `/projects/wadden-sea`
- Dashboard: `app/projects/wadden-sea/page.tsx` (project-specific)
- Supplier ITP programme: `/projects/wadden-sea/itp` → dynamic route
- Project NOI requirements: `/projects/wadden-sea/noi` → dynamic route
- NOI Creator: `/projects/wadden-sea/noi/create` → dynamic route
- ITP Sign-Off: `/projects/wadden-sea/itp-sign-off` → dynamic route
- Project Reports: `app/projects/wadden-sea/reports/page.tsx` (project-specific)

The workspace follows the Quality Management visual structure: hero, top meta/status row, tabs, KPI cards, panels, filters, and compact registers.

At phone widths the workspace inherits the whole-IMS bottom navigation, one-column grids/forms, collapsible panels, and automatic labelled register cards with expandable secondary fields. Keep project-specific desktop layouts unchanged and use `data-mobile-table="scroll"` only when a card representation would lose ITP/NOI meaning.

## Internal ITP (part 1, 22 Dec 2026)

- Route `/projects/internal-itp` (`src/components/InternalItpPage.tsx`), one page for every project. Every ITP belongs to a project (owner confirmed internal ITPs are project related; the no-project choice was removed on 22 Dec 2026). Each project workspace has an `Internal ITP` tab linking to it with `?project=`, and it is in the Project Management sidebar. Permission area `projects / internal-itp`.
- Upload a Word or Excel ITP; it is read in the browser by `src/lib/internalItp.ts`, which does not depend on a template: numbered activities (1.1) mark the table, party columns are those filled with control codes, other columns are matched by heading. The uploader confirms Enshore's column, what each code means, steps to keep, run names (for example one per cable) and optionally who does each role. Steps whose timing says re-confirm are flagged on later runs.
- Tables `internal_itps`, `internal_itp_runs`, `internal_itp_run_steps` (`scripts/sql/internal_itp.sql`); the file is stored in the `project-documents` bucket under `internal-itp/`. Tests: `scripts/tests/internalitp.test.mts`.
- Revisions: `Upload new revision` reads the new file, carries over project, Enshore column, code meanings, run names and assignees, shows added/removed/changed steps (`compareRevisions`), links `supersedes_id` and sets `superseded_at` on the old one, which stays readable under Earlier revisions. Deleting the newest revision makes the previous one current. When sign-off is built, decide which signed steps carry over (unchanged steps only).
- Part 2, phone sign-off (`/projects/internal-itp/sign?run=`, `src/components/ItpFieldSignOff.tsx`; shown without the side rail). My steps / all steps, one step per screen, photo or file, Pass / Problem / N/A, Reopen with a reason, Re-confirm on later runs. Passing without evidence warns and records `no_evidence`. Every sign-off is queued in IndexedDB with its photos (`src/lib/itpOfflineQueue.ts`) and sent in order; ids are generated on the phone so resending is harmless. `public/itp-sw.js` (scope limited to the sign route) lets the screen reopen with no signal after it was opened once with signal. Rules in `src/lib/itpSignOff.ts` (tests `itpsignoff.test.mts`). SQL `scripts/sql/internal_itp_signoff.sql` (files table; events table is insert and select only). ITPs with signed steps can only be deleted by an Admin. A new revision starts unsigned. Not built yet: client sign-off by stage or step, hold point board, PDF record, NCR raised from a problem with details filled, witness notices.
- ITPs are not always worked in number order (owner, 22 Dec 2026): no warnings about earlier unsigned steps or holds, and no notifications for assigned or next steps. A hold point is a label on its own step. The `past_hold` column is no longer set.
- Holds never block (agreed with the owner). Not built yet, agreed next: phone sign-off with photo evidence including no-signal saving, client sign-off by stage or single step using the existing emailed one-time code, then a hold point board and PDF record. Nothing is signed off in part 1.

## Supplier ITP Programme

- Stores physical current-revision documents in the `project-documents` Supabase bucket.
- Retains revision history and identifies the current revision.
- Extracts document number, title, revision, supplier, and related metadata where possible.
- Supports scope classification and colour distinction for Trencher, Barge, and other configured scopes.
- Register rows remain editable and deletable through the UI.
- Revision replacement must archive the former current revision rather than destroy document history.

## ITP Stage Gate (review then approval)

- Every ITP revision goes through two gates: **Gate 1 Review** (the assigned reviewer) then **Gate 2 Approval** (the assigned approver). States on `project_itp_revisions.workflow_state`: Awaiting Review, Awaiting Approval, With Supplier, Approved. Setup: run `scripts/sql/project_itp_stage_gate.sql` once (adds the gate columns, `project_itp_activity` trail, `project_itp_comments` log, a trigger that locks the gate columns to the server, and carries the existing register over). Until it is run the pages show a setup notice.
- Code: rules in `src/lib/itpWorkflow.ts` (shared), server actions and emails in `src/lib/itpWorkflowServer.ts`, API `app/api/projects/itp-workflow/route.ts`, daily reminders `app/api/projects/itp-workflow/reminders/route.ts` (weekday 07:30 UTC in `vercel.json`, needs `CRON_SECRET`; add `?dry=1` to preview). UI: register `src/components/ItpTrackerPage.tsx`, ITP record `src/components/ItpRecordPage.tsx` at `/projects/{projectKey}/itp/{itpId}`, shared bits `src/components/ItpWorkflowParts.tsx`, styles `.itp-*` in `app/globals.css`.
- Rules: there is **no default approver**. The reviewer and approver are chosen per ITP from People (the approver can be chosen by the reviewer when they recommend approval). The approver must differ from the reviewer; an administrator can override with a written reason, which is logged. One accountable reviewer, plus an optional also-copied list. Only the named person, signed in, can decide a gate; the server stamps name, date and time. Comments, returns and rejections need a written reason. A new revision restarts Gate 1 and carries the previous reviewer, approver and copy list forward as defaults.
- Clock: each gate gets 3 working days (Mon to Fri, public holidays not excluded). Reminders: the working day before it is due, daily once overdue (the Quality Lead, found by People role containing "quality lead", is copied on the third), then weekly. An ITP with no reviewer prompts whoever uploaded it.
- Emails (Resend, `documents@enshoresubsea.com`) and in-app notifications go out at: review request, approval request, approved, returned to reviewer, comments or rejection (to the uploader, who passes them to the supplier), assignment change, and reminders. Every email, including a failed one, is written to the ITP's activity trail. Links open the ITP record behind the normal IMS login.
- Comments are stored per revision in `project_itp_comments` (kinds: Review note, Approval note, Supplier comment, General). Supplier comments have an Open or Closed marker; open ones from earlier revisions are flagged to the reviewer and approver on the next revision.
- Compatibility: the older register fields (`overall_stage`, `overall_status`, `next_action`, `due_date`, `enshore_reviewer`, `enshore_decision`, `enshore_reviewed_at`) are still written by the server so the project dashboards and Management Review keep working; do not edit them from the browser (the trigger refuses decision fields). ITPs approved before the stage gate are marked `legacy_approved` and show "Approved before the stage gate" with no reviewer or approver names.
- Team comments (Gate 1): the reviewer can **Share for team comments** before deciding. Setup: run `scripts/sql/project_itp_team_comments.sql` once (adds `project_itp_comment_requests`; until then the option errors with a setup message and everything else works). Sharing does not move the gate (state stays Awaiting Review). Each person chosen from People Management gets an email, a due date (default 3 working days) and the reviewer's note; they add ordinary General comments, then press "I have finished commenting" (or "I have no comments"), which emails the reviewer. Late people get automatic reminders from the daily reminder run (daily for three days, then weekly) and the reviewer has a manual Remind button. Requests are closed when the reviewer decides.
- Issuing comments: "Record comments as issued" (the old "Issue comments to the supplier") lists the General comments on the revision. Ticked ones become Supplier comments with an Open marker; unticked ones stay General (internal). The reviewer copies the generated text (or downloads Word or Excel, `src/lib/itpCommentExport.ts`) into their own email to the supplier. The IMS does not email the supplier or, by default, the uploader (optional tick); the trail says the comments were sent by the reviewer outside the IMS. Rejections still email the uploader.
- Not built yet (discussed): sending rejection or comments directly to the supplier from the IMS (needs a supplier contact on each ITP, a preview-and-send step and a trail entry), a supplier reply page, register export, an optional client gate, and an approval record PDF.

## Project NOI Requirements

- Data source: `project_noi_points`.
- Extracts the W/H involvement points of the column the user confirms as Enshore's from PDF, scanned, Word and Excel ITPs (see ITP Column Picker).
- Supports composite codes containing W or H, including W/H, R/W, and M/W.
- Supports manual point creation when supplier layouts cannot be extracted reliably.
- Filters cover ITP number, ITP title, supplier, point type and status.
- Planned date, NOI number, status and notes are editable in the register.
- Issued rows expose an NOI link that opens the saved record in the Creator.
- People-assignment controls should continue to use People Management as their source.

## ITP Column Picker (NOI Tracker scanner)

- Core logic: `src/lib/noiColumnGrid.ts` (pure, shared by the server and the browser). Route: `app/api/projects/noi-extract/route.ts`. UI: `src/components/NoiTrackerPage.tsx`.
- The scanner no longer guesses which column belongs to Enshore. It reads EVERY inspection column of the ITP (heading plus the code in each row), shows them as cards with their W / H / W/H counts, and the person confirms Enshore's column. W/H points are then taken from that column only.
- Works for PDF (text position), Word (.docx tables, including Word repeating page headers and legends such as `Contr = Contractor [Enshore]`) and Excel (merged heading cells are filled across their span).
- A column that looks like Enshore's (Enshore, ENS, Contractor [Enshore]) is pre-selected as "Suggested" when exactly one such column holds marks and no separate Client/Employer column holds marks too. Supplier, 3rd party, TPI, Class, BV, HSG and MWS columns are flagged "Supplier".
- Scanned PDF pages, and pages whose table layout cannot be read from the text (for example rows without numbers), are read visually through the OpenAI vision service in short page batches, only after the user confirms in a dialog.
- A cell holding both Witness and Hold is always recorded as `W/H` (never W or H alone).
- The chosen column heading is remembered per column layout in `project-documents/{project-key}/extraction-mappings/column-choice-{fingerprint}.json` and pre-selected as "Your choice" next time.
- The scan runs as short phased requests (`grid`, `visual-grid-chunk`, `grid-merge`); the server reads the stored ITP from its file path so no upload size limit applies.
- Pages / tables / sheets without a numbered row use the closest reference printed on the row, or `n/a`.

## ITP Review Points

- Tracks the review (R) and approval (A) points in the Enshore column of each ITP. Code: `src/lib/reviewPoints.ts` (rules), `src/lib/reviewPointsServer.ts` + `app/api/projects/review-points/route.ts` (all writes), `src/components/ReviewPointsPanel.tsx` (UI), `src/lib/reviewPointsReport.ts` (PDF / Excel). Setup: run `scripts/sql/project_review_points.sql` once (tables `project_review_points`, `project_review_point_events`, `project_review_signers`); until then the pages show a setup notice.
- Where it appears: a **Review Points** tab in each project workspace (`/projects/{projectKey}/review-points`, register and by-ITP views, scan button) and a **Review Points** tab on Overall Inspections (all projects, with open points by reviewer and by project for resource planning).
- Which marks count: R, R/A, A, A/V, M/R. Anything containing W or H stays a witness / hold point in the NOI Tracker (never duplicated here), M on its own is not tracked, N/A is never a review point.
- Points come in from the NOI Tracker scan (a second list under the W/H points, from the same confirmed column) or from **Scan ITPs for review points** on the project page, which uses each ITP's remembered or suggested Enshore column and lists ITPs that need a column picked or are scanned PDFs. Re-scanning never duplicates a point; a new ITP revision's points start as Pending.
- Workflow: Pending, then Accepted or Failed (a reason is required to fail). Reopen returns a point to Pending and is logged. No attachments.
- Sign-off is digital: the signer's name (from People Management, matched on login email), the date and the time are set by the server at the moment of the decision, never taken from the browser. Only emails in `project_review_signers` can accept, fail or reopen (currently Jordan Beaton and Louise Harvey; add a row to widen it). Bulk sign-off writes one decision and one history entry per point. Anyone with edit access can assign a reviewer and target date. Every change is kept in `project_review_point_events`.
- Reports: PDF and Excel from the tracker's filters. The **Client** version shows a failed point as "Pending - resubmission required" and omits failure reasons, reviewers and target dates; the **Internal** version includes them.

## NOI Creator

- Controlled source template: `assets/templates/ENS-HSEQ-FRM-074-Notice-of-Inspection.docx`.
- Word route: `app/api/projects/noi-create/route.ts`.
- Supports selecting multiple inspection points from one supplier for a single NOI.
- Sequential numbering currently uses the highest issued number with a baseline of `003`; the first available new sequence is therefore `004` when no later NOI remains issued.
- Generates a controlled Word document and a visually matched one-page PDF.
- Persists editable form data, Word output and PDF output under `project-documents/wadden-sea/nois/{NOI number}/`.
- Saving writes the inspection date to each selected point's `planned_date` and sets status to `NOI Issued`.
- Reopening reads the linked tracker points and saved form data. A common tracker planned date is authoritative if it has subsequently changed.
- Editing can add or remove linked inspection points and regenerate both outputs.
- Delete NOI removes saved files/details, clears the NOI number, returns linked points to `Planned`, preserves their planned dates, and recalculates the next sequence.
- Legacy NOIs created before editable storage cannot recover form values that were never saved; complete and save them once to establish the stored record.

## Project Reports, Open Points and Lookahead

- Project Reports consolidates the Wadden Sea monthly annex workflows for Audit NCRs, Audit Programme, Open Points, and eight-week inspection lookahead.
- Audit selections can be filtered and selected without leaving the current report screen.
- The NOI register is the preferred master source for the eight-week lookahead.
- Existing Excel upload remains available as a fallback during transition.
- Outputs include Word and/or PDF where required for insertion into the client monthly report.
- Open Points database migration: `scripts/sql/project_open_points.sql`.
- Open Points UI: `src/components/WaddenSeaOpenPoints.tsx`, mounted as the `Open Points` Project Reports tab.
- It provides a dashboard, shared IMS filter/register pattern, simplified create/edit workflow, controlled project settings, People-linked Raised By/Owner fields, NCR linkage, evidence, client-document tracking, deadline automation, closure controls and aligned Excel/Word/PDF outputs.
- NOI, ITP and Risk links were deliberately removed from Open Points because they complicated normal use without a reliable operational relationship. Historic database columns remain available for traceability.
- Project phases are controlled dropdown values with Add New support; phase/settings changes are retained in `project_open_point_settings_history`.
- Excel, Word and PDF register outputs share the same controlled eight-column structure and Wadden Sea/IMS report identity.

### MOC Register annex (Project Reports tab: MOC Register)

- Nexans asked for a Management of Change register annex in the monthly report, one per project (BA3, LW2, LW4). The register itself is a SharePoint workbook (`Wadden-Sea-MOC-Register.xlsx`, sheets Register, Actions, Guide) that MOC coordinators keep up to date; nothing is stored in the IMS database.
- UI: `src/components/WaddenSeaMocRegister.tsx`. The user uploads the workbook, picks the project and the report date, checks the preview (warnings for statuses still marked To confirm and for MOCs past their implementation end date), then generates Word or PDF.
- Logic: `src/lib/mocRegister.ts` (parse workbook with SheetJS using Excel serial dates, filter by Applies to, counts) and `src/lib/mocRegisterDocs.ts` (Word and PDF in the same house style as the other annexes). Cost and the workbook Internal Notes column are deliberately never output.
- Header names on the Register and Actions sheets are matched by label, so columns can be reordered but not renamed. Applies to accepts All, BA3, LW2, LW4 or combinations such as BA3 & LW2.
- MOC-007 must not be shown as closed until Daniel Fraser updates it himself. Statuses for MOC-001 to MOC-005 were inferred and are marked To confirm in the workbook.


#### MOC numbering and the IMS MOC section

- Apply `scripts/sql/moc_project_series.sql` once, BEFORE deploying the matching code. It adds `moc_series` (one counter per numbering series), series/project/applies-to/implementation/next-step fields on `moc_reports`, and triggers that allocate the next number on insert, refuse to change an issued number, and hand back the newest number if it is deleted straight away (the Create MOC rollback).
- Series: `ens` (company-wide, ENS-MOC-001...) and `wadden-sea` (Nexans, NEX-MOC-001...). The one existing company MOC, MOC-001, is renamed ENS-MOC-001. Projects are added in the app, not in code or SQL: see "One list of projects" below.
- Create MOC (`app/moc/page.tsx`) asks: project or company-wide, which project, which parts (BA3, LW2, LW4 or All). The number shown is a preview; the database assigns the real one. Numbered project MOCs have no Delete button: a withdrawn MOC is closed so the client never sees a gap.
- Project MOCs get a PROJECT REPORTING block (applies to, client reference, implementation dates, next step/owner/due, status still to be confirmed, internal notes). It stays editable after approval. Internal notes are never output.
- `scripts/import-wadden-sea-mocs.mjs <workbook> [--extras json] [--apply]` loads the seven Wadden Sea MOCs and 51 actions (numbers kept, titles as written, every action owner blank, original owners and non-date targets kept in the internal notes). Dry run by default; safe to re-run, it skips MOCs that already exist.
- The MOC Register annex reads the live IMS MOCs by default (`loadFromIms` in `src/components/WaddenSeaMocRegister.tsx`); uploading a workbook remains as an alternative.
- The central Actions register is the master list, so the 51 imported actions were also raised there (source MOC, project Wadden Sea, department HSEQ, owner blank, linked to their NEX-MOC number via `linked_moc_id` / `linked_moc_action_key`, using the same field mapping as `syncMocActionsToCentralActions`). The import script only fills the MOC action plans, so any future import must raise the central actions too, or open and save each MOC once. Saving a MOC later keeps the two in step.
- MOC is its own IMS module (home card "Management of Change", own side menu, `moduleKey: "moc"`, area `register`) and is no longer under Quality Management. Access follows the person's Quality setting unless they have MOC rows of their own; Part Access people need `scripts/sql/moc_module_permissions.sql` run once (it copies their old `quality/moc` tab row to `moc/register`). Run it before or straight after deploying, or those people lose the MOC menu until it is run. Links from the Quality dashboard into `/moc` are unchanged.
- **One list of projects ("One list of projects").** A project is a row in `ims_reference_projects` (type Project, with a `project_key`) plus its MOC numbering series in `moc_series` (prefix, optional `parts`). Admins add one with **Add project** (Project Management > Projects, or Admin > Reference data), which calls `POST /api/project-registry` (admin only; prefix 3 to 4 letters, unique; key made from the name). Everything reads `GET /api/project-registry` through `useProjectRegistry` (`src/lib/useProjectRegistry.ts`): the Projects page cards, the project side menu (`AppShell`), Overall Inspections, the standard project dashboard (`/projects/[projectKey]`, `ProjectDashboardPage`; Wadden Sea keeps its own page), Create MOC (series), the `?project=` MOC filter, and the client MOC register report (`MocRegisterAnnex`, in the MOC Reports view and in Wadden Sea Project Reports). ITP, NOI, review points, inspection records and ITP sign-off already take the project key from the address (`/projects/[projectKey]/...`) and use `getProject()` defaults for an unknown key. Parts are optional: no parts means no "which part" question and no "Applies to" box. Run `scripts/sql/project_registry.sql` once; until it is run the code falls back to Wadden Sea and Baltic Power (`FALLBACK_PROJECTS`, and Wadden Sea's BA3/LW2/LW4 in the MOC page). Still project-specific by design: Wadden Sea's own dashboard and Project Reports annexes (open points, lookahead, audit), `hse_observation_projects`, and per-project access control (new projects fall under the general Project Management permission).
- The MOC detail panel is a four-stage workbench (`MocStageBar`, `MocLivePreview`, `computeMocChecks` in `src/components/MocWorkbench.tsx`): Describe (A, B, project reporting), Assess (D, F, G, H, I), Plan (C, E, J), Sign-off (K, L, M). It edits the same record state as before, so Save, PDF and Word are unchanged. `computeMocChecks` lists what the PDF/Word print blank (shown above the live preview); if a PDF field is added, add its check there. Actions and affected/risk documents are compact tables; actions accept rows pasted from Excel (Action, Owner, Target, Status). Sign-off is never auto-assumed: the full list of involved parties stays, each needs Approve or Inform ticked and a person chosen, and "Email all chosen reviewers" sends the existing `/api/moc-signoff` email (decision link + PDF summary) to rows not yet sent.
- Sign-off emails (`/api/moc-signoff`) attach the **full MOC PDF**, built in the browser by `generatePdfFor(..., "base64")` and posted with the request; the short server-built summary is only the fallback (PDF failed, or over ~3.5MB). Status follows the reviewers: sending the first review-row decision request moves a Draft MOC to In Review; when every review row ticked Approve has approved (`/api/moc-signoff-action`), an In Review MOC moves to Approved and the co-ordinator and sender are emailed; a rejection (like comments) emails the co-ordinator, the MOC stays In Review, and "Mark Approved" is blocked while a row is rejected. Plain Save never writes an older status over the database value.
- Every name on the MOC form (co-ordinator, manager, next step owner, action owners, reviewers, acceptance, close-out) uses the shared `PersonPicker` (`src/components/PersonPicker.tsx`): type to search the active People register, pick a person, shown as a chip with their department; only people in the register can be chosen. A name already saved that is not in the register (older free text) shows as "Not in People register" so it can be replaced, never silently lost. Because the picker contains a button, wrap it in `<Field group>` (a div), never a label. Form boxes follow the IMS form standard (42px, brand focus ring, 13px labels, white section cards, tinted table cells); fields the PDF/Word would print blank show a small amber note.
- The compliance and acceptance map is in `docs/codex/WADDEN_SEA_OPEN_POINTS_COMPLIANCE.md`.
- The Employer source identifies the activity as `CA_Act_1699`; do not relabel it `CA_ACT_1669` without a revised controlled source.
- CDE upload and Employer decisions remain human-controlled steps. The IMS tracks due dates, references and evidence but does not integrate directly with the Employer CDE.

## Validation Priorities

1. Upload a new Supplier ITP revision and confirm current/archive revision behavior.
2. Scan representative PDF, image-based and Word ITP layouts and verify party-column targeting.
   - Include the Baltic Power Employer Surveillance layout and confirm Task # is retained.
3. Create a multi-point NOI, verify its planned dates in the tracker, and compare Word/PDF output.
4. Reopen the NOI from the tracker in a separate authenticated session, edit it, and confirm stored files are replaced.
5. Delete the latest trial NOI and confirm linked points return to Planned and the next number recalculates correctly.
6. Verify the Dashboard, ITP/NOI registers, NOI Creator and Project Reports against `MOBILE_COMPATIBILITY_HANDOVER.md`, including card expansion, document controls, date inputs and generated-output actions.
7. Verify Open Points create/edit, People dropdowns, Add New Phase history, NCR linking, evidence, cumulative filters and all three register outputs.

## Guardrails

- Do not treat every W/H anywhere on a page as a Client/Enshore/Contractor requirement; identify the correct party column first.
- Do not delete archived ITP revisions when uploading a replacement.
- Do not overwrite controlled template labels, footer identity, revision information or response/signature sections.
- Do not reuse an NOI number that is still assigned to an issued record.
- Preserve planned dates when deleting an NOI; deletion removes the notice, not the underlying inspection requirement.

## Overall Inspections

- Route: `app/inspections/page.tsx` (top-level, not under `/projects/[projectKey]`). Nav entry added to `projectNavItems` and a launch card on `app/projects/page.tsx`.
- Permission target: `{ moduleKey: "projects", areaKey: "inspections" }`, registered in `src/lib/imsPermissionRegistry.ts` (route `/inspections`). `getAccessAreaFromHref` in `AppShell.tsx` maps `/inspections` to the existing `projects` access area — the same permission gate as the rest of Project Management.
- Purpose: a cross-project, business-wide 8-week lookahead of every inspection (who is attending, which project, which ITP, which part of the ITP), grouped by project, fully filterable, with a manual-entry path for inspections that have no ITP/NOI behind them.
- Deliberately does not replace or modify the Wadden Sea dashboard (`app/projects/wadden-sea/page.tsx`) or Project Reports (`app/reports/project/page.tsx`) — those stay exactly as they are because their existing outputs feed the client's monthly report. Overall Inspections only reads Wadden Sea's `project_noi_points`/`project_itps` data; it does not write to them.
- Data model:
  - ITP/NOI-derived rows come live from the existing `project_noi_points` (joined to `project_itps` for the document number/supplier), across every `project_key`, not just Wadden Sea. Each row in that table is its own inspection line — activity description, section number, W/H type, planned date, status.
  - `project_noi_attendees` (new, `scripts/sql/project_inspections.sql`) — one row per individual `project_noi_points.id` (`point_id`, unique) holding that point's attendees/location/duration/notes. Keyed by point rather than by NOI number so these can be recorded even before a point has been bundled into an issued NOI. `NoiCreatorPage.tsx` upserts one row per selected point on save, in addition to everything it already saved — this is additive only and does not change the Word/PDF/Storage-JSON flow NOI Creator already had. Deleting an NOI in NOI Creator no longer clears this data (it belongs to the point, not the NOI grouping). Overall Inspections lets you edit planned date, location, duration, internal notes and attendees directly against any ITP/NOI-derived row from its detail panel — the date write goes to `project_noi_points.planned_date` (the same field NOI Tracker's own register already treats as editable), the rest to `project_noi_attendees`.
  - `project_inspection_attachments` (new, same SQL file) — file evidence for any Overall Inspections row (ITP/NOI-derived or manual), keyed by `inspection_id` matching the page's own `InspectionEvent.id` (`noi-<point id>` or `manual-<manual inspection id>`), so one table covers both sources. Files upload to the existing `project-documents` storage bucket under `{project_key}/inspection-attachments/{inspection_id}/`, following the same upload/signed-URL pattern as `WaddenSeaOpenPoints.tsx` evidence.
  - `project_manual_inspections` (new, same SQL file) — free-standing manual inspection entries. `project_key`/`project_label` are plain text (not tied to `projectRegistry.ts`), so a brand-new project can be logged here immediately without a code change. Includes `attendees` (jsonb), `client_visible`, internal-only `notes` (never exported), and `noi_number` (new column — see below).
  - **Apply `scripts/sql/project_inspections.sql` in the Supabase SQL editor before relying on attendees, manual entries, or generating an NOI from a manual entry** — it is additive/idempotent and safe to re-run; until the `noi_number` column and widened `status` check constraint are applied, generating an NOI from a manual inspection will fail with a database error.
- Client sharing follows the existing house convention: filter on screen (project, source, status, W/H type, attendee/company search, client-visible-only), then export exactly that filtered set to Excel or PDF. There is no live/shareable link for this register, by design.
- The 8-week window always starts at the current ISO week (Monday); "Full Register" view drops the date window and lists everything, including undated/backlog entries.
- The lookahead grid and the register table below it are both sorted by project name, then date — a mix of ITP/NOI and manual rows across several projects no longer appears in arbitrary/insertion order.
- The lookahead grid chip does not show the literal word "Manual" — it shows the W/H type when set, otherwise it is left blank (date still shows). ITP/NOI and manual chips share the same colour; manual entries are not visually flagged as an alert.
- Manual entries can generate a real NOI. The detail panel's "Open in NOI Creator" link is now available for manual rows too, at `/projects/{key}/noi/create?manual=<manual inspection id>`. `NoiCreatorPage.tsx` detects this query param and switches into "manual mode": it skips the supplier/point-selection step (Step 1 becomes a read-only summary of the single manual activity), pre-fills Step 2 from the manual inspection's own fields, and on save writes the generated `noi_number` back onto `project_manual_inspections` (status becomes `NOI Issued`) instead of onto `project_noi_points`. Manual-sourced and ITP-sourced NOIs share one numbering sequence per project (`nextSequence` now considers both tables) — do not reuse a number assigned to either kind of record. Deleting a manual-derived NOI clears `project_manual_inspections.noi_number`/`status` back to `Planned`, the same way it resets `project_noi_points` for the ITP-derived case.
- Every generated NOI attaches itself to the inspection record. On a successful save, `NoiCreatorPage.tsx` writes rows into `project_inspection_attachments` for the Word and PDF it just generated (`inspection_id` = `noi-<point id>` for each selected point, or `manual-<manual inspection id>` in manual mode), so opening that row in Overall Inspections shows the NOI documents alongside anything manually uploaded there. Re-saving the same NOI number replaces its own attachment rows rather than duplicating them, and never touches attachments a user added separately.
- NOI/ITP-derived rows stay read-only here (edit via the existing NOI Creator — the detail panel links straight to `/projects/{key}/noi/create?noi=...`); manual entries can be created/edited/deleted from this page and can now also be pushed into NOI Creator to generate a notice, all gated by the same `canCreate`/`canEdit` permission flags as the rest of Action/Project Management.
- Attendees entered through NOI Creator are free text (name/company/contact/email) and are not required to match a People Management record. Overall Inspections' detail panel and the manual inspection form still edit attendees via a People Management dropdown, but when an attendee's name does not match any active person, the entered name/company is now shown as read-only text above the dropdown instead of silently rendering a blank "Select..." — the data was already saved and already counted correctly in the Attendees column, it just was not visible.

## Baltic Power

- Entry route: `/projects/baltic-power`.
- Tabs mirror the Wadden Sea operational workspace except Project Reports: Dashboard, ITP Tracker, NOI Tracker, NOI Creator, and ITP Sign-Off.
- Baltic Power records use the separate `baltic-power` project key and storage paths; do not mix them with Wadden Sea records.
- ITP Sign-Off detects every numbered phase heading in the standard ITP structure, presents unselected phase checkboxes, and then requires explicit selection of the individual task IDs/activity descriptions within each chosen phase. Select all/Clear are convenience controls only; the stored request, recipient email and evidence certificate contain only the explicitly checked tasks. Multiple selected phases are issued as separate auditable decisions to a free-entry recipient email.
- In the sign-off evidence register, the Items count expands its record to show the stored task IDs and activity descriptions inline, so users can review the signed-off scope without opening the ITP or certificate.
- Baltic Power NOI numbering is project-specific and starts at `001`; subsequent numbers use the highest NOI number already assigned to Baltic Power inspection points plus one.
- The external confirmation records recipient email, confirmed full name, decision, reason where rejected, and exact decision timestamp. It deliberately does not collect a drawn signature.
- The recipient must verify access to the intended mailbox with a six-digit, ten-minute one-time code before the decision is accepted. After the decision, the IMS generates an immutable PDF certificate, stores its SHA-256 hash and storage path, attaches it to a confirmation email sent to recipient and originator, and retains the request, verification and confirmation provider message IDs.
- Database setup: `scripts/sql/project_itp_sign_off.sql`. Apply through the Supabase SQL editor before live testing; it has not been applied from the repository.
- Validate extraction against the complete controlled Baltic Power ITP, especially continuation rows and surveillance columns, before relying on the issued phase record.

## Inspection Records covering several NOIs

- One Inspection Record can cover several NOIs from the same project (`src/components/InspectionRecordsPage.tsx`). The NOIs are stored together in the existing `inspection_records.noi_number` text column as `004, 005, 006` (helpers in `src/lib/inspectionNoi.ts`: `splitNoiList`, `joinNoiList`, `formatNoiRefs`), so single-NOI records are unchanged and nothing is converted. Each point snapshot now also carries its `noi_number`. The NOI list only offers NOIs from the page's own project, so projects cannot be mixed.
- Files can be tagged to particular NOIs with the optional `inspection_record_files.noi_numbers` text column (empty = every NOI on the record). Run `scripts/sql/inspection_record_file_nois.sql` once in the Supabase SQL editor; until it is run, saving still works and tagged files simply apply to every NOI.
- The notification route resolves ITP number, title and supplier across every point's ITP (joined when there is more than one), the email and subject list every NOI, and the pack file name shortens to `NOI-004 and 7 more Document Pack.zip` above three NOIs.

## Weekly Wadden Sea lookahead email

- Automatic weekly email of the eight-week lookahead (PDF attachment plus an HTML summary: total, Hold, Witness, count per week; a "no scheduled inspections planned" note when empty). Logic in `src/lib/lookaheadEmail.ts` (server-side data load mirroring the Project Reports annex: live `project_noi_points` plus `project_manual_inspections` where `client_visible`, 8 ISO weeks from this Monday, cancelled excluded; jsPDF + autotable in Node; Resend with attachment).
- Route `app/api/projects/lookahead-email/route.ts`: `GET` is the cron (same `CRON_SECRET` bearer as the ITP reminders; `?dry=1` previews). `POST` is from the Project Reports card: `save` (recipients and on/off) and `test` (sends to the signed-in person only); both Admin or Manager only.
- Schedule: `vercel.json` runs it at 11:00 and 12:00 UTC on Wednesdays; the code sends only when UK time is the chosen weekday and at or past the chosen hour (default Wednesday 12:00) and `last_sent_on` is not today, so it goes once at midday UK time in both GMT and BST. This needs a Vercel plan that allows several cron jobs.
- Settings: table `project_lookahead_email_settings` (`scripts/sql/project_lookahead_email.sql`, run once). Default OFF. UI: `src/components/LookaheadEmailCard.tsx` at the bottom of the lookahead tab. Recipients are all in one email's `To` line.
- Only Wadden Sea is registered (`PROJECTS` in `lookaheadEmail.ts`); another project is one entry there plus a card on its report page.
