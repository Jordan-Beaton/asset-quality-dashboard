// Scheduled jobs: one place that knows which jobs exist, lets a scheduler (or an admin pressing Run now) start them, writes down
// every run, and checks that each job has run when it should. Writing a run down never stops a job: if the log table is not set
// up yet, or a write fails, the job carries on exactly as before.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash, timingSafeEqual } from "node:crypto";
import { Resend } from "resend";
import { getSiteOrigin } from "./inviteLinks";
import { getSettings, londonNow, runWeeklyLookahead } from "./lookaheadEmail";
import { runReminders } from "./itpWorkflowServer";
import { callerTrigger, jobService, recordRun, withJobLog } from "./jobLog";

export { callerTrigger, withJobLog };

export type JobRun = { id: string; job: string; trigger: string; started_at: string; finished_at: string | null; ok: boolean; outcome: string | null };
export type JobResult = { ok: boolean; outcome: string; detail?: unknown };
export type Problem = { job: string; text: string };

export type JobDef = {
  name: string;
  title: string;
  description: string;
  schedule: string;
  // false for a job that has its own route and cannot be started from here (it is still logged and checked)
  runnable: boolean;
  run?: (service: SupabaseClient, request: Request) => Promise<JobResult>;
};

export const JOBS: JobDef[] = [
  {
    name: "weekly-lookahead",
    title: "Weekly lookahead email",
    description: "Sends the Wadden Sea eight-week lookahead (PDF and summary) to the client every Wednesday from midday UK time. Sends once a day at most.",
    schedule: "Wednesdays from 12:00 UK time",
    runnable: true,
    run: async (service) => {
      const result = await runWeeklyLookahead(service);
      const outcome = result.results.map((item) => item.outcome).join(" | ") || "Nothing to do.";
      return { ok: !result.results.some((item) => /^Failed/i.test(item.outcome)), outcome, detail: result };
    },
  },
  {
    name: "itp-reminders",
    title: "ITP reminders",
    description: "Reminds whoever holds an ITP review or approval gate when it is due, overdue or unassigned. Sends once a day at most per ITP.",
    schedule: "Weekday mornings, 07:30",
    runnable: true,
    run: async (service, request) => {
      const origin = getSiteOrigin(request) || new URL(request.url).origin;
      const result = await runReminders(service, origin, false);
      const warnings = result.warnings.length;
      return { ok: true, outcome: `Checked ${result.checked}, sent ${result.sent.length}${warnings ? `, ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}.`, detail: result };
    },
  },
  {
    name: "speak-up-reminders",
    title: "Speak Up reminders",
    description: "Sends each Speak Up handler a short list of cases close to a target date. References and dates only. It runs from its own address to keep Speak Up private.",
    schedule: "Every day, 07:00",
    runnable: false,
  },
  {
    name: "job-watchdog",
    title: "Job watchdog",
    description: "Checks that each job above has run when it should and emails the alert list if one has not.",
    schedule: "Every day, 14:30",
    runnable: true,
    run: async (service) => {
      const { problems, alerted } = await runWatchdog(service);
      return { ok: true, outcome: problems.length ? `${problems.length} problem${problems.length === 1 ? "" : "s"} found${alerted ? ", alert sent." : "."}` : "All jobs are on schedule.", detail: { problems } };
    },
  },
];
export const jobByName = (name: string) => JOBS.find((job) => job.name === name) || null;

// ------------------------------------------------------------------ who may call

const sha = (value: string) => createHash("sha256").update(value).digest();
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

// A scheduler proves itself with the CRON_SECRET bearer token (Vercel) or the trigger key header (Supabase).
export function verifyJobCaller(request: Request) {
  const secret = process.env.CRON_SECRET;
  const key = process.env.JOBS_TRIGGER_KEY || process.env.LOOKAHEAD_TRIGGER_KEY;
  const bearer = request.headers.get("authorization") || "";
  const suppliedKey = request.headers.get("x-job-key") || request.headers.get("x-lookahead-key") || "";
  return Boolean((secret && same(bearer, `Bearer ${secret}`)) || (key && suppliedKey && same(suppliedKey, key)));
}

// ------------------------------------------------------------------ writing runs down

// Starts a job from the registry and writes the run down.
export async function executeJob(job: JobDef, request: Request, trigger: string): Promise<JobResult> {
  const startedAt = new Date();
  let result: JobResult;
  try {
    if (!job.run) throw new Error("This job cannot be started from here.");
    result = await job.run(jobService(), request);
  } catch (error) {
    result = { ok: false, outcome: `Failed: ${error instanceof Error ? error.message : "the job could not run"}` };
  }
  await recordRun({ job: job.name, trigger, startedAt, ok: result.ok, outcome: result.outcome, detail: result.detail });
  return result;
}

// ------------------------------------------------------------------ is each job on schedule

export type ProblemInput = {
  now: Date;
  runs: JobRun[]; // newest first
  lookahead: { enabled: boolean; recipients: number; send_weekday: number; send_hour: number; last_sent_on: string | null } | null;
};

const londonDate = (value: string | Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(value));

export function evaluateProblems(input: ProblemInput): Problem[] {
  const problems: Problem[] = [];
  const now = londonNow(input.now);
  const runsOf = (job: string) => input.runs.filter((run) => run.job === job);
  const ranToday = (job: string) => runsOf(job).some((run) => londonDate(run.started_at) === now.date);

  // the most recent run of any job that failed in the last day
  for (const job of JOBS) {
    const latest = runsOf(job.name)[0];
    if (latest && !latest.ok && input.now.getTime() - Date.parse(latest.started_at) < 26 * 3_600_000) {
      problems.push({ job: job.name, text: `The last run failed: ${latest.outcome || "no detail"}` });
    }
  }

  // the weekly email: two hours after its send time on its send day it must have gone out
  const la = input.lookahead;
  if (la && la.enabled && la.recipients > 0 && now.weekday === la.send_weekday && now.hour >= la.send_hour + 2 && la.last_sent_on !== now.date) {
    problems.push({ job: "weekly-lookahead", text: ranToday("weekly-lookahead") ? "It checked in today but the email has not gone out." : "The scheduler has not run it today, and the email has not gone out." });
  }

  // daily jobs: only judged once they have run at least once, so switching this on never raises a false alarm
  if (now.weekday <= 5 && now.hour >= 10 && runsOf("itp-reminders").length > 0 && !ranToday("itp-reminders")) problems.push({ job: "itp-reminders", text: "It has not run today." });
  if (now.hour >= 10 && runsOf("speak-up-reminders").length > 0 && !ranToday("speak-up-reminders")) problems.push({ job: "speak-up-reminders", text: "It has not run today." });
  return problems;
}

export async function loadRuns(service: SupabaseClient, limit = 400): Promise<{ runs: JobRun[]; setupMissing: boolean }> {
  const { data, error } = await service.from("ims_job_runs").select("id,job,trigger,started_at,finished_at,ok,outcome").order("started_at", { ascending: false }).limit(limit);
  if (error) return { runs: [], setupMissing: true };
  return { runs: (data || []) as JobRun[], setupMissing: false };
}

export async function findProblems(service: SupabaseClient, now = new Date()) {
  const { runs, setupMissing } = await loadRuns(service);
  let lookahead: ProblemInput["lookahead"] = null;
  try {
    const settings = await getSettings(service, "wadden-sea");
    if (settings) lookahead = { enabled: settings.enabled, recipients: settings.recipients.length, send_weekday: settings.send_weekday, send_hour: settings.send_hour, last_sent_on: settings.last_sent_on };
  } catch { /* the lookahead table is not set up: nothing to check */ }
  return { problems: setupMissing ? [] : evaluateProblems({ now, runs, lookahead }), runs, setupMissing };
}

// ------------------------------------------------------------------ alerts

export type AlertSettings = { emails: string[]; last_alert_on?: string; last_signature?: string };

export async function getAlertSettings(service: SupabaseClient): Promise<AlertSettings> {
  const { data } = await service.from("ims_job_settings").select("value").eq("key", "alerts").maybeSingle();
  const value = (data?.value || {}) as Partial<AlertSettings>;
  return { emails: Array.isArray(value.emails) ? value.emails : [], last_alert_on: value.last_alert_on, last_signature: value.last_signature };
}

export async function saveAlertSettings(service: SupabaseClient, settings: AlertSettings, by: string) {
  const { error } = await service.from("ims_job_settings").upsert({ key: "alerts", value: settings, updated_at: new Date().toISOString(), updated_by: by });
  if (error) throw new Error(error.message);
}

// Builds and sends the alert email. Returns an error message, or "" when it was sent.
export async function sendAlertEmail(to: string[], problems: Problem[], isTest = false): Promise<string> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.DOCUMENT_NOTIFICATIONS_FROM_EMAIL;
  if (!apiKey || !from) return "Email is not configured on this environment.";
  const rows = problems.map((p) => `<li><strong>${jobByName(p.job)?.title || p.job}</strong>: ${p.text}</li>`).join("");
  const banner = isTest ? `<p style="background:#ECECE7;padding:8px 12px;border-radius:8px"><strong>This is a test.</strong> Nothing is wrong. It shows what an alert looks like and proves the email reaches you.</p>` : "";
  const result = await new Resend(apiKey).emails.send({
    from, to, subject: `${isTest ? "[TEST] " : ""}IMS scheduled job needs attention (${problems.length})`,
    html: `${banner}<p>The Enshore IMS job watchdog found ${problems.length === 1 ? "a problem" : `${problems.length} problems`}:</p><ul>${rows}</ul><p>Open the IMS, Admin / Settings, Scheduled Jobs to see the history and press Run now.</p>`,
  });
  return result.error ? result.error.message : "";
}

export async function runWatchdog(service: SupabaseClient) {
  const { problems } = await findProblems(service);
  const settings = await getAlertSettings(service);
  let alerted = false;
  const today = londonNow().date;
  const signature = problems.map((p) => `${p.job}:${p.text}`).sort().join("|");
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.DOCUMENT_NOTIFICATIONS_FROM_EMAIL;
  // one email per day for the same set of problems
  if (problems.length && settings.emails.length && apiKey && from && !(settings.last_alert_on === today && settings.last_signature === signature)) {
    const failure = await sendAlertEmail(settings.emails, problems);
    if (!failure) {
      alerted = true;
      await saveAlertSettings(service, { ...settings, last_alert_on: today, last_signature: signature }, "job watchdog");
    }
  }
  return { problems, alerted };
}
