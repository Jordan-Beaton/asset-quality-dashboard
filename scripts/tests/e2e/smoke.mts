// Browser smoke test for the live IMS. READ ONLY: it signs in, looks at pages and reads; it never creates, edits or deletes anything.
//
//   npm run test:e2e
//
// Settings (environment variables):
//   IMS_BASE_URL       the site to test (default: the live site)
//   IMS_TEST_EMAIL     } a dedicated test account. Without these, only the checks that need no sign-in run.
//   IMS_TEST_PASSWORD  }
//   CHROME_PATH        a Chrome or Edge to use (found automatically on Windows, Mac and the GitHub runners)
//   IMS_STRICT_CONSOLE set to 1 to fail on any browser console error (otherwise they are reported as warnings)
//
// What it catches: a page that will not load, a page stuck on "Loading", a page that sends you back to the sign-in, a script
// crash, a project showing the wrong name, MOC figures leaking between projects, and scheduled-job routes that stop answering.

import fs from "node:fs";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

const BASE = (process.env.IMS_BASE_URL || "https://asset-quality-dashboard.vercel.app").replace(/\/+$/, "");
const EMAIL = process.env.IMS_TEST_EMAIL || "";
const PASSWORD = process.env.IMS_TEST_PASSWORD || "";
const STRICT = process.env.IMS_STRICT_CONSOLE === "1";
const CHROME = process.env.CHROME_PATH || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((path) => fs.existsSync(path));

let passes = 0;
let failures = 0;
let warnings = 0;
const pass = (name: string) => { passes += 1; console.log("PASS", name); };
const fail = (name: string, why: string) => { failures += 1; console.log("FAIL", name, `\n     ${why}`); };
const warn = (name: string, why: string) => { warnings += 1; console.log("WARN", name, `\n     ${why}`); };
const section = (title: string) => console.log(`\n== ${title}`);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Console messages that are not worth reporting.
const IGNORED = [/favicon/i, /ResizeObserver/i, /Download the React DevTools/i];

// ---------------------------------------------------------------- checks that need no sign-in

async function publicChecks() {
  section("Without signing in");
  for (const path of ["/projects", "/documents", "/admin", "/moc", "/inspections", "/api/jobs"]) {
    const response = await fetch(BASE + path, { redirect: "manual" });
    const location = response.headers.get("location") || "";
    if ([301, 302, 303, 307, 308].includes(response.status) && /\/login/.test(location)) pass(`${path} sends a signed-out visitor to the sign-in page`);
    else fail(`${path} sends a signed-out visitor to the sign-in page`, `got ${response.status} ${location}`);
  }
  // Scheduled-job addresses refuse a caller with no key, from the route's own code (a redirect here would mean the login gate is in the way).
  for (const path of ["/api/jobs/weekly-lookahead", "/api/jobs/itp-reminders", "/api/jobs/job-watchdog", "/api/projects/lookahead-email", "/api/projects/itp-workflow/reminders", "/api/speak-up/reminders"]) {
    const response = await fetch(BASE + path, { redirect: "manual" });
    const body = await response.text();
    if (response.status === 401 && /Not allowed/.test(body)) pass(`${path} refuses a caller with no key (answers 401)`);
    else fail(`${path} refuses a caller with no key (answers 401)`, `got ${response.status} ${body.slice(0, 80)}`);
  }
  const post = await fetch(`${BASE}/api/jobs/weekly-lookahead`, { method: "POST", redirect: "manual" });
  if (post.status !== 200 && post.status !== 500) pass("starting a job without signing in is refused"); else fail("starting a job without signing in is refused", `got ${post.status}`);
}

// ---------------------------------------------------------------- the signed-in tour

async function openPage(browser: Browser, setup?: (page: Page) => Promise<void>) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  if (setup) await setup(page);
  return page;
}

async function visit(page: Page, path: string, expects: Array<string | RegExp> = []) {
  const consoleErrors: string[] = [];
  const crashes: string[] = [];
  const onConsole = (message: { type: () => string; text: () => string }) => { if (message.type() === "error" && !IGNORED.some((rule) => rule.test(message.text()))) consoleErrors.push(message.text()); };
  const onCrash = (error: unknown) => { crashes.push(String((error as Error)?.message ?? error)); };
  page.on("console", onConsole); page.on("pageerror", onCrash);
  try {
    const response = await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 30000 });
    // wait for the page to finish its first load (they show "Loading..." while they fetch)
    await page.waitForFunction(() => { const t = document.body.innerText; return t.length > 120 && !/Status:\s*\n?\s*Loading/.test(t) && !/^\s*Loading/.test(t); }, { timeout: 25000 }).catch(() => undefined);
    await wait(900);
    const text = await page.evaluate(() => document.body.innerText);
    const here = new URL(page.url()).pathname;
    const problems: string[] = [];
    if (!response || response.status() >= 400) problems.push(`HTTP ${response?.status()}`);
    if (/^\/login/.test(here)) problems.push("was sent back to the sign-in page");
    if (/Status:\s*\n?\s*Loading/.test(text) || /^\s*Loading/.test(text)) problems.push("still showing Loading after 25 seconds");
    if (crashes.length) problems.push(`script crashed: ${crashes[0].slice(0, 120)}`);
    for (const expected of expects) if (!(typeof expected === "string" ? text.includes(expected) : expected.test(text))) problems.push(`missing ${expected}`);
    if (problems.length) fail(path, problems.join("; "));
    else pass(path);
    if (consoleErrors.length) {
      const note = `${consoleErrors.length} console error(s), first: ${consoleErrors[0].slice(0, 140)}`;
      if (STRICT) fail(`${path} (console)`, note); else warn(`${path} (console)`, note);
    }
    return text;
  } finally {
    page.off("console", onConsole); page.off("pageerror", onCrash);
  }
}

async function signedInTour(browser: Browser) {
  section(`Signed in as the test account (${EMAIL})`);
  const page = await openPage(browser);
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector('input[type="email"]', { timeout: 20000 });
  await page.type('input[type="email"]', EMAIL, { delay: 5 });
  await page.type('input[type="password"]', PASSWORD, { delay: 5 });
  await Promise.all([page.waitForFunction(() => !location.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => undefined), page.click('button[type="submit"]')]);
  if (/^\/login/.test(new URL(page.url()).pathname)) { fail("sign in", "still on the sign-in page after submitting; check the test account's email and password"); return; }
  pass("sign in");

  const registry = (await page.evaluate(() => fetch("/api/project-registry", { cache: "no-store" }).then((r) => r.json()))) as { projects?: Array<{ key: string; name: string; mocCount: number }> };
  const projects = registry.projects || [];
  if (!projects.length) { fail("project list", "the project list came back empty"); return; }
  pass(`project list (${projects.map((p) => p.name).join(", ")})`);

  section("Home, Project Management and the shared pages");
  await visit(page, "/home");
  const projectsText = await visit(page, "/projects", projects.map((p) => p.name));
  const rows = await page.$$eval(".ims-ws-row", (nodes) => nodes.length).catch(() => 0);
  if (rows === projects.length) pass(`Project Management lists every project (${rows})`); else fail("Project Management lists every project", `${rows} rows for ${projects.length} projects`);
  void projectsText;
  await visit(page, "/inspections", ["Overall Inspections"]);
  await visit(page, "/documents", ["Document Control", /Loaded \d+ documents/]);
  await visit(page, "/reports/project", ["Eight-Week Inspection Lookahead"]);
  await visit(page, "/moc", ["Management of Change"]);

  for (const project of projects) {
    section(`Project: ${project.name}`);
    const base = `/projects/${project.key}`;
    await visit(page, base, [project.name === "Wadden Sea" ? "Wadden Sea" : project.name, "ITP Tracker", "NOI Tracker", "MOC"]);
    await visit(page, `${base}/itp`, ["ITP Tracker"]);
    await visit(page, `${base}/noi`, ["NOI Tracker"]);
    await visit(page, `${base}/noi/create`, ["NOI Creator"]);
    await visit(page, `${base}/review-points`, [`Review Points · ${project.name}`]);
    await visit(page, `${base}/inspection-records`, ["Inspection Records"]);
    await visit(page, `${base}/itp-sign-off`, [`${project.name} · Documented evidence`]);
    // a project with no MOCs must show none (the dashboard once showed other projects' MOCs)
    const moc = await visit(page, `/moc?project=${project.key}`, ["Management of Change"]);
    if (project.mocCount === 0) {
      if (/Active MOCs\s*\n?\s*0\b/.test(moc)) pass(`${project.name}: MOC dashboard shows no MOCs`); else fail(`${project.name}: MOC dashboard shows no MOCs`, "figures are not zero for a project with no MOCs");
    }
  }

  section("Admin (only if the test account is an Admin)");
  const admin = await visit(page, "/admin?view=jobs");
  if (/Scheduled Jobs/.test(admin) && /Weekly lookahead email/.test(admin)) pass("Scheduled Jobs tab shows the jobs");
  else warn("Scheduled Jobs tab", "not shown to this account (needs Admin access), skipped");
  await page.close();
}

// The sign-in form is what every signed-in check relies on, so check the browser can open it and find its fields.
async function loginPageCheck(browser: Browser) {
  section("The sign-in page, in a real browser");
  const page = await openPage(browser);
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 30000 });
  const found = await page.waitForSelector('input[type="email"]', { timeout: 20000 }).then(() => true).catch(() => false);
  const password = await page.$('input[type="password"]');
  const submit = await page.$('button[type="submit"]');
  if (found && password && submit) pass("the sign-in page shows an email box, a password box and a Sign in button"); else fail("the sign-in page shows an email box, a password box and a Sign in button", `email ${found}, password ${Boolean(password)}, button ${Boolean(submit)}`);
  await page.close();
}

async function main() {
  console.log(`Testing ${BASE}`);
  await publicChecks();
  if (!CHROME) { warn("browser", "no Chrome or Edge found, so the browser checks were skipped (set CHROME_PATH)"); }
  else {
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
    try {
      await loginPageCheck(browser);
      if (!EMAIL || !PASSWORD) warn("signed-in checks", "no IMS_TEST_EMAIL / IMS_TEST_PASSWORD set, so the signed-in checks were skipped");
      else await signedInTour(browser);
    } finally { await browser.close(); }
  }
  console.log(`\n${passes} passed, ${failures} failed, ${warnings} warning${warnings === 1 ? "" : "s"}`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => { console.error("The smoke test could not finish:", error); process.exit(1); });
