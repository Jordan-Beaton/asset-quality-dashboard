# Admin / Settings Codex Handover

Admin / Settings controls login users, invites, permissions, reference data, and audit log. It is separate from People Management records.

## Routes

- Admin console: `app/admin/page.tsx`
- Admin settings/system: `app/admin/system/page.tsx`
- People roles/admin access: `app/admin/people-roles/page.tsx`
- Admin actions: `app/admin/actions/page.tsx`
- Admin assets: `app/admin/assets/page.tsx`
- Admin departments: `app/admin/departments/page.tsx`
- Admin document control: `app/admin/document-control/page.tsx`
- Admin risk: `app/admin/risk/page.tsx`

## Current Admin UI

- Admin / Settings is simplified to:
  - Users & Access
  - Reference Data
  - Audit Log
- Cluttered Roles, Company, and Notifications tabs were removed from the active Admin UI.
- Users & Access detail panel should stay professional and uncluttered.
- "Command Center" layout pass (3 alternate layouts were mocked up as Artifacts and reviewed before implementation; this one was chosen): the Users & Access tab now opens with the 6 `QualityKpiCard`s (IMS Users, Active Access, Pending Invites, Admins, Departments, Projects/Sites) that previously only existed under the unreachable `activeView === "dashboard"` state — that dead-code block is untouched and still unreachable, this only reuses its existing `userStats`/`departments`/`projects` values in a second place. Pending Access Requests render as a horizontal scrollable card row (`requestQueue`/`requestCard` styles) instead of a vertical stack. The per-person permissions editor (`modulePermissionStackStyle`, used by `renderPersonPermissionEditor`) and the Invite New User form's module list (`invitePermissionRowsStyle`/`invitePermissionRowStyle`) both now lay out as a responsive 2-column grid of module cards instead of one long vertical list — this is a CSS-only change to the container/card styles; the underlying Full/Part Access/None segmented control, per-area View/Create/Edit checkboxes, and Permission Override dropdown logic are byte-for-byte unchanged.

## Permissions

- Central permission registry: `src/lib/imsPermissionRegistry.ts`.
- Users & Access and application route enforcement both read the same registry. New modules/tabs must be added there once; do not create another hard-coded Admin permission list.
- Generic `ims_tab_permissions` rows now determine Full, Part Access or None when rows exist, so new modules do not require a new `people` access column.
- Legacy module access columns remain fallback values for existing users who do not yet have rows for a newly registered module.
- Lessons Learnt and Project Management are registered as independent permission modules. Project areas cover Projects, Wadden Sea, Supplier ITP, NOI and Project Reports/Open Points.
- People Management and Management Review have been added to permission controls.
- Module cards on Home remain visible but show No Access if the user has no access.
- `None` module permission now denies module access properly.
- Fine-grained tab permissions are stored and used for route/page access.
- Admin / Settings now has direct page-level create/edit permission guards:
  - Create permission is required to invite new users and add reference departments/projects.
  - Edit permission is required to change existing user access, send setup/reset links, update role defaults, save company settings, and save tab permissions.
  - Matching primary write controls are disabled for restricted users.

## Invite/Login Flow

- Login now includes a public `Request access` workflow for first name, last name, Enshore email, controlled department, reason and requested modules.
- Fixed a long-standing bug (present since the feature was added on 4 Aug 2026) where the email field's HTML `pattern` attribute in `app/login/page.tsx` contained doubled backslashes (`[^@\\s]+@enshoresubsea\\.com` in source), which JSX passes through literally rather than collapsing to a single escape. The compiled regex required a literal backslash character before `s` and before `.com`, so it rejected every email address, including plain ones like `name@enshoresubsea.com` — not just addresses with punctuation in the local part. Fixed to a single-backslash pattern (`[^@\s]+@enshoresubsea\.com`); verified against both a plain address and one with dots/hyphens in the local part (e.g. `medic.olympic-triton@enshoresubsea.com`).
- Public API: `app/api/access-requests/route.ts`. It accepts only `@enshoresubsea.com`, validates active departments/modules and blocks duplicate Pending requests.
- Database queue: `ims_access_requests`, created by `scripts/sql/admin_settings.sql`. No anonymous table policy is exposed; the server route writes through the service role after validation.
- A request does not create an account. Master Admin sees a Pending Access Requests notice on IMS Home and the review queue in Users & Access.
- `Review & Prepare` pre-fills the Invite User workflow and gives requested modules view-only access initially. Admin must review/adjust permissions before sending.
- Successful account preparation marks the request Approved. Rejections are recorded and written to the Admin audit log.
- Login page handles Supabase invite/reset links.
- It exchanges invite/recovery code/token into a Supabase session before updating password.
- Confirm password was added.
- Invite links should avoid `Auth Session Missing`.
- Admin invite flow creates/saves user and permissions first, then attempts email invite.
- If email fails or is rate-limited, the user still exists.
- `Copy Setup Link` exists in Admin / Settings -> Users & Access.
- Copy Setup Link generates a secure Supabase setup link without sending email.
- Use Copy Setup Link when Supabase's own auth email sending is rate-limited.
- If invite email fails, status should clearly say user was created but invite failed.
- Invite/reset emails (`sendExistingInvite`, `inviteUser` in `app/api/admin-settings/route.ts`) go through Supabase Auth's own `resetPasswordForEmail`/`admin.inviteUserByEmail`, not Resend.
- **Resolved 15 Sep 2026**: Supabase Auth's SMTP was on the default shared sender, which has a very low built-in rate limit (~2 per hour) — this was being hit after only 1-2 invite/reset sends and was previously mis-documented as a Resend limit. Fixed by configuring custom SMTP in Supabase Dashboard -> Authentication -> Emails -> SMTP Settings, pointed at Resend (`smtp.resend.com`, port 465, username `resend`, password = the Resend API key, sender `noreply@enshoresubsea.com`). Confirmed working via a live test reset email. Invite/reset emails now send through the same Resend infrastructure as the app's own notification emails and are no longer subject to Supabase's shared-sender limit. Copy Setup Link remains available as an email-free fallback regardless.

## Scheduled Jobs (added 7 Dec 2026)

- One address for scheduled jobs: `GET /api/jobs/<name>` (see `src/lib/jobs.ts` for the registry). A scheduler proves itself with the `CRON_SECRET` bearer token (Vercel) or the `x-job-key` header matching `JOBS_TRIGGER_KEY` (Supabase). `LOOKAHEAD_TRIGGER_KEY` is still accepted. `POST /api/jobs/<name>` is an Admin pressing Run now. The login gate (`src/lib/supabase/middleware.ts`) lets only a GET to `/api/jobs/<name>` through without a session.
- Jobs: `weekly-lookahead`, `itp-reminders`, `job-watchdog` (runnable from the registry) and `speak-up-reminders` (logged and checked, but it keeps its own route and privacy handling).
- Every run is written to `ims_job_runs` (`scripts/sql/ims_jobs.sql`). Logging never stops a job; if the table is missing the jobs run as before. The three original routes (`/api/speak-up/reminders`, `/api/projects/itp-workflow/reminders`, `/api/projects/lookahead-email` GET) are unchanged apart from `withJobLog`, and Vercel's crons in `vercel.json` still call them as the backup scheduler.
- Supabase schedules the jobs on the minute (`scripts/sql/ims_jobs_schedule.sql`, needs `JOBS_TRIGGER_KEY` in Vercel and the same value in the SQL). The daily watchdog (14:30 UTC) checks each job ran when it should (`evaluateProblems`) and emails the alert list stored in `ims_job_settings`, once a day per set of problems.
- Admin / Settings, Scheduled Jobs tab: jobs, last runs, problems, Run now, alert list. Tests of the watchdog rules: `scripts/tests/jobs-watchdog.test.mts` (run with `npx tsx`).
- Login gate exceptions for the older job routes are still in place; they can be removed once nothing calls those addresses.

## Supabase And Env Notes

- Vercel env vars include Supabase URL, anon key, service role, Resend key, notification from email, and OpenAI key.
- Never print secrets.
- User may rotate keys later, but current focus is functionality.
- Supabase Auth's SMTP is now configured to use Resend (see above) — both the app's own notification emails and Supabase's invite/reset emails now go through Resend, though as separate sending paths (one via the app's `RESEND_API_KEY` calls, one via Supabase's own SMTP integration).
- `NEXT_PUBLIC_SITE_URL` should ideally be set to the deployed site URL.
- If `NEXT_PUBLIC_SITE_URL` is missing, the app falls back to Vercel URL/origin.

## SQL/Admin Security

- `scripts/sql/admin_settings.sql` was updated and run.
- Unique people email index exists: `people_email_unique_clean_idx`.
- Duplicate Peter/Paul Ridley issue was resolved manually in Supabase.
- Peter Ridley access works.
- Admin settings SQL includes `people_access` and `management_review_access` columns.

## Recommended Next Work

- Treat Admin / Settings as the next active IMS hardening phase.
- Verify Admin invite flow on Vercel:
  - submit a public access request
  - confirm the Admin-only Home notification and Users & Access queue
  - prepare the request and verify requested modules default to view-only
  - adjust permissions, send the invite, and confirm the request becomes Approved
  - reject a test request and confirm the audit entry
  - create user
  - set permissions
  - use Copy Setup Link
  - user creates password
  - permissions apply correctly
- Test invite-email success, rate-limit/failure messaging, and the Copy Setup Link fallback separately.
- Verify create/edit/read-only behavior for Master Admin, full-access, create-only, edit-only and read-only users.
- Polish the Users & Access detail panel using shared IMS panels, compact filters and predictable action grouping.
- Confirm Reference Data changes feed controlled dropdowns without duplicating People Management.
- Expand Audit Log coverage for user access, permission, setup-link and sensitive reference-data changes.
- Add future permission areas through `IMS_PERMISSION_REGISTRY`; saving Users & Access will automatically persist the corresponding generic rows.
- Keep the three-tab scope; do not restore Roles, Company or Notifications as cluttered top-level tabs without a proven operational need.

## Standard access (18 Dec 2026)

- `Standard User` is an `ims_roles` row (`scripts/sql/ims_standard_user_role.sql`, additive): Quality, HSE and Action Full; Document Control Read (a role cannot hold Part Access, which needs per-person `ims_tab_permissions` rows); Asset, Risk, Management Review, People, Admin None. Lessons Learnt, Project Management and MOC follow Quality access (`getEffectiveModuleAccess`), so they are Full too. The same SQL makes `people.system_role` default to `Standard User` for new People records.
- Roles are applied through `people.system_role`. A person's own module settings (`people.*_access`) and per-area rows (`ims_tab_permissions`) still win, so anyone set up by hand is unaffected. Do not edit the `Viewer` role to do this: existing users with some modules unset would silently change.
- Admin > Users & Access > Standard access previews and applies the move (`standardAccess` action in `app/api/admin-settings/route.ts`, rules in `src/lib/standardAccess.ts`, tests in `scripts/tests/standardaccess.test.mts`). The server recomputes the list on every call. It moves only people who are active, have an email, have no personal access settings, no area rows, have never signed in, and are on Viewer. Everyone else is left alone and listed by reason in the preview. The move is written to the audit log with the names moved.
- Known gap: `GET /api/admin-settings` reads `ims_tab_permissions` with Supabase's default 1,000-row limit, so the Admin screen can under-report area permissions for people past that limit. The standard access action reads them page by page and is not affected.
