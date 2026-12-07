import { NextResponse } from "next/server";
import { ItpWorkflowError, resolveActor, serviceClient } from "../../../../src/lib/itpWorkflowServer";
import { callerTrigger, executeJob, jobByName, verifyJobCaller } from "../../../../src/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 60;

// The one address for scheduled jobs.
// GET  /api/jobs/<name>: called by a scheduler (Supabase, or Vercel as a backup). It proves itself with the CRON_SECRET bearer token
//      or the trigger key header, and the run is written down in the job log.
// POST /api/jobs/<name>: an Admin pressing Run now on Admin / Settings, Scheduled Jobs. A normal run: a job that already did
//      its work today (such as the weekly email) will say so rather than do it twice.

const headers = { "Cache-Control": "no-store" };
type Params = { params: Promise<{ name: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    if (!verifyJobCaller(request)) return NextResponse.json({ error: "Not allowed." }, { status: 401, headers });
    const job = jobByName((await params).name);
    if (!job || !job.runnable) return NextResponse.json({ error: "Unknown job." }, { status: 404, headers });
    const result = await executeJob(job, request, callerTrigger(request));
    return NextResponse.json({ job: job.name, ...result }, { status: result.ok ? 200 : 500, headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The job could not run." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const actor = await resolveActor(serviceClient());
    if (!actor.isAdmin) throw new ItpWorkflowError("Only an Admin can run a job from here.", 403);
    const job = jobByName((await params).name);
    if (!job || !job.runnable) throw new ItpWorkflowError("Unknown job.", 404);
    const result = await executeJob(job, request, "manual");
    return NextResponse.json({ job: job.name, ...result }, { headers });
  } catch (error) {
    if (error instanceof ItpWorkflowError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    return NextResponse.json({ error: error instanceof Error ? error.message : "The job could not run." }, { status: 500, headers });
  }
}
