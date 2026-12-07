import { NextResponse } from "next/server";
import { ItpWorkflowError, resolveActor, serviceClient } from "../../../src/lib/itpWorkflowServer";
import { JOBS, findProblems, getAlertSettings, saveAlertSettings, sendAlertEmail, type JobRun } from "../../../src/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 60;

// Admin / Settings, Scheduled Jobs: GET gives the page its jobs, recent runs, problems and alert list; POST saves the alert list.

const headers = { "Cache-Control": "no-store" };
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export async function GET() {
  try {
    const service = serviceClient();
    const actor = await resolveActor(service);
    if (!actor.isAdmin && !actor.isManager) throw new ItpWorkflowError("Only an Admin or Manager can see scheduled jobs.", 403);
    const { problems, runs, setupMissing } = await findProblems(service);
    const alerts = setupMissing ? { emails: [] as string[] } : await getAlertSettings(service);
    const recent = new Map<string, JobRun[]>();
    for (const run of runs) recent.set(run.job, [...(recent.get(run.job) || []), run].slice(0, 6));
    return NextResponse.json({
      setupMissing,
      canRun: actor.isAdmin,
      alerts: alerts.emails,
      problems,
      jobs: JOBS.map((job) => ({ name: job.name, title: job.title, description: job.description, schedule: job.schedule, runnable: job.runnable, runs: recent.get(job.name) || [] })),
    }, { headers });
  } catch (error) {
    if (error instanceof ItpWorkflowError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load the jobs." }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  try {
    const service = serviceClient();
    const actor = await resolveActor(service);
    if (!actor.isAdmin) throw new ItpWorkflowError("Only an Admin can change the alert list.", 403);
    const body = (await request.json().catch(() => ({}))) as { action?: string; emails?: unknown };
    if (body.action === "test-alert") {
      // a sample alert to the signed-in Admin only, never to the whole list
      if (!actor.email) throw new ItpWorkflowError("Your email address could not be found.", 400);
      const failure = await sendAlertEmail([actor.email], [{ job: "weekly-lookahead", text: "This is a sample problem, so you can see what an alert looks like." }], true);
      if (failure) throw new ItpWorkflowError(`The test alert could not be sent: ${failure}`, 502);
      const saved = (await getAlertSettings(service)).emails;
      return NextResponse.json({ ok: true, message: `Test alert sent to ${actor.email}. Check your inbox and junk folder. Real alerts go to the saved list: ${saved.length ? saved.join(", ") : "nobody yet (the list is empty)"}.` }, { headers });
    }
    if (body.action !== "save-alerts") throw new ItpWorkflowError("Unknown action.", 400);
    const seen = new Set<string>();
    const emails: string[] = [];
    for (const item of Array.isArray(body.emails) ? body.emails : []) {
      const email = String(item || "").trim().toLowerCase();
      if (!email) continue;
      if (!EMAIL.test(email)) throw new ItpWorkflowError(`"${email}" is not a valid email address.`, 400);
      if (!seen.has(email)) { seen.add(email); emails.push(email); }
    }
    if (emails.length > 10) throw new ItpWorkflowError("The alert list is limited to 10 addresses.", 400);
    const existing = await getAlertSettings(service);
    await saveAlertSettings(service, { ...existing, emails }, actor.email);
    return NextResponse.json({ ok: true, message: emails.length ? "Saved. Alerts will go to these addresses." : "Saved. No alert emails will be sent." }, { headers });
  } catch (error) {
    if (error instanceof ItpWorkflowError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save." }, { status: 500, headers });
  }
}
