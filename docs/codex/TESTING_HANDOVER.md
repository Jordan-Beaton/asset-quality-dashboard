# Testing Handover

Added 7 Dec 2026 (Phase 2 of the robustness roadmap).

## Logic tests: `npm test`

- Runs `scripts/tests/run.mts`, which loads each `*.test.mts` file: NOI lists, project names and codes, lookahead email and UK time, the Excel extract of inspection points, scheduled jobs (watchdog rules, who may call a job, the log wrapper) and the MRB builder (ZIP opening, attachments, NOI selection, page numbers, bookmarks, no result wording).
- Uses `tsx` (a dev dependency). The tests never touch a database or the live site: `run.mts` gives the Supabase client a URL that points nowhere.
- **Run `npm test` before every push**, together with `npx tsc --noEmit`, `npm run check:ui` and `npm run build`.
- To add a test: create `scripts/tests/<name>.test.mts` using `check`, `ok` and `section` from `./harness`, then add `<name>` to the list in `run.mts`. Every bug found by hand should get a test.
- Pure logic worth testing should be exported as a function (see `buildPointRows` in `src/lib/itpPointsExport.ts`) rather than buried in a page.

## Live site smoke test: `npm run test:e2e`

- `scripts/tests/e2e/smoke.mts`, built on `puppeteer-core` and an installed Chrome or Edge. **Read only**: it signs in, reads pages and never creates, edits or deletes anything.
- Without a test account it runs the checks that need no sign-in (signed-out visitors go to the sign-in page, the scheduled-job addresses answer 401 from their own code, the sign-in form is there).
- With `IMS_TEST_EMAIL` and `IMS_TEST_PASSWORD` it signs in and visits Home, Project Management, Overall Inspections, Documents, Project Reports, MOC and, for every project in the registry, its dashboard, every tab and its MOC page. It fails on a page that will not load, is stuck on "Loading", sends you back to sign-in, or crashes; on a project showing the wrong name; and on MOC figures that are not zero for a project with no MOCs. Browser console errors are warnings unless `IMS_STRICT_CONSOLE=1`.
- Use a dedicated test account with the widest view access available, never a person's own account, and deactivate it when it is no longer needed. Never put its password in a file.

## GitHub Actions: `.github/workflows/checks.yml`

- On every push to main: logic tests and the UI contract check; then, after waiting for Vercel to deploy, the smoke test.
- Every morning at 06:00 UTC: the smoke test again, so a problem that appears without a push is still caught.
- The smoke test reads `IMS_TEST_EMAIL` and `IMS_TEST_PASSWORD` from the repository's Actions secrets (Settings, Secrets and variables, Actions). Without them it runs only the sign-in-free checks.
- A failed run emails whoever pushed. These checks warn; they do not stop Vercel from deploying.
