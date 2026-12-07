// Writing a scheduled job's run down. Kept small and separate on purpose: the scheduled routes that already existed (including the
// private Speak Up one) use only this, without pulling in the email and PDF code. A failure to write a run never stops a job.

import { createClient } from "@supabase/supabase-js";

export function callerTrigger(request: Request) {
  const named = (request.headers.get("x-job-trigger") || "").toLowerCase();
  if (named === "supabase" || named === "vercel" || named === "manual") return named;
  const agent = (request.headers.get("user-agent") || "").toLowerCase();
  if (agent.includes("vercel-cron")) return "vercel";
  if (agent.includes("pg_net")) return "supabase";
  return "unknown";
}

export function jobService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("The job log is not configured.");
  return createClient(url, key);
}

export async function recordRun(run: { job: string; trigger: string; startedAt: Date; ok: boolean; outcome: string; detail?: unknown }) {
  try {
    await jobService().from("ims_job_runs").insert({
      job: run.job, trigger: run.trigger, started_at: run.startedAt.toISOString(), finished_at: new Date().toISOString(),
      ok: run.ok, outcome: run.outcome.slice(0, 600), detail: run.detail === undefined ? null : JSON.parse(JSON.stringify(run.detail)),
    });
  } catch {
    /* logging must never stop a job */
  }
}

// For the routes that already existed: runs the original handler untouched, then writes down what it did. A refused call (401),
// which is just someone knocking on the door, and a dry run are not written down.
export async function withJobLog(jobName: string, request: Request, handler: (request: Request) => Promise<Response>, summarise: (body: Record<string, unknown>) => string): Promise<Response> {
  const startedAt = new Date();
  const response = await handler(request);
  try {
    const dry = new URL(request.url).searchParams.get("dry") === "1";
    if (!dry && response.status !== 401) {
      const body = (await response.clone().json().catch(() => ({}))) as Record<string, unknown>;
      const ok = response.status < 400;
      await recordRun({ job: jobName, trigger: callerTrigger(request), startedAt, ok, outcome: ok ? summarise(body) : `Failed: ${String(body.error || response.status)}`.slice(0, 300), detail: ok ? body : { status: response.status, error: body.error } });
    }
  } catch {
    /* logging must never change the response */
  }
  return response;
}

