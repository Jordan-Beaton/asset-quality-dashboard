import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ItpWorkflowError, resolveActor, serviceClient } from "../../../../src/lib/itpWorkflowServer";
import { withJobLog } from "../../../../src/lib/jobLog";
import { PROJECTS, getSettings, londonNow, runWeeklyLookahead, sendLookahead, type LookaheadRecipient } from "../../../../src/lib/lookaheadEmail";

export const runtime = "nodejs";
export const maxDuration = 60;

// GET: called by the schedulers on Wednesdays (the Supabase schedule in scripts/sql/project_lookahead_email_schedule.sql, with
//      Vercel's own cron in vercel.json as a backup). It sends the weekly Wadden Sea eight-week lookahead once, from midday UK time,
//      and every call is recorded on the card. Add ?dry=1 to see what would happen without sending anything.
// POST: from the Project Reports page. { action: "save", ... } changes the recipients and the on/off switch (Admin or Manager);
//      { action: "test" } sends the real email to the signed-in person only.

const headers = { "Cache-Control": "no-store" };
const sha256 = (value: string) => createHash("sha256").update(value).digest();
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function fail(error: unknown, fallback: string) {
  if (error instanceof ItpWorkflowError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
  return NextResponse.json({ error: error instanceof Error ? error.message : fallback }, { status: 500, headers });
}

export async function GET(request: Request) {
  return withJobLog("weekly-lookahead", request, handleSchedule, (body) => {
    const results = Array.isArray(body.results) ? (body.results as Array<{ outcome?: string }>) : [];
    return results.map((item) => item.outcome).filter(Boolean).join(" | ") || "Ran.";
  });
}

async function handleSchedule(request: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    const triggerKey = process.env.LOOKAHEAD_TRIGGER_KEY;
    if (!secret && !triggerKey) throw new ItpWorkflowError("The weekly lookahead is not set up on this environment.", 503);
    const supplied = request.headers.get("authorization") || "";
    const suppliedKey = request.headers.get("x-lookahead-key") || "";
    const allowed = (secret ? timingSafeEqual(sha256(supplied), sha256(`Bearer ${secret}`)) : false)
      || (triggerKey ? timingSafeEqual(sha256(suppliedKey), sha256(triggerKey)) : false);
    if (!allowed) throw new ItpWorkflowError("Not allowed.", 401);
    const dry = new URL(request.url).searchParams.get("dry") === "1";
    const result = await runWeeklyLookahead(serviceClient(), { dry });
    return NextResponse.json({ dryRun: dry, ...result }, { headers });
  } catch (error) {
    return fail(error, "The weekly lookahead could not run.");
  }
}

export async function POST(request: Request) {
  try {
    const service = serviceClient();
    const actor = await resolveActor(service);
    if (!actor.isAdmin && !actor.isManager) throw new ItpWorkflowError("Only an Admin or Manager can change or test the weekly lookahead email.", 403);
    const body = (await request.json().catch(() => ({}))) as { action?: string; projectKey?: string; enabled?: boolean; recipients?: Array<{ email?: string; name?: string }> };
    const projectKey = String(body.projectKey || "wadden-sea");
    if (!PROJECTS[projectKey]) throw new ItpWorkflowError("Unknown project.", 400);

    if (body.action === "test") {
      const sent = await sendLookahead(service, { projectKey, to: [{ email: actor.email, name: actor.name }], isTest: true });
      return NextResponse.json({ ok: true, message: `Test sent to ${actor.email} with ${sent.records} inspection${sent.records === 1 ? "" : "s"}. Nothing went to the client.` }, { headers });
    }

    // Sends the real email to the saved recipients right now (Admin or Manager). Used when the scheduled run did not go out.
    if (body.action === "send") {
      const settings = await getSettings(service, projectKey);
      if (!settings || !settings.recipients.length) throw new ItpWorkflowError("There are no saved recipients. Add them and press Save first.", 400);
      const sent = await sendLookahead(service, { projectKey, to: settings.recipients });
      const status = `Sent now by ${actor.name || actor.email} to ${sent.sent} recipient${sent.sent === 1 ? "" : "s"} with ${sent.records} inspection${sent.records === 1 ? "" : "s"}.`;
      await service.from("project_lookahead_email_settings").update({ last_sent_on: londonNow().date, last_sent_at: new Date().toISOString(), last_status: status }).eq("project_key", projectKey);
      return NextResponse.json({ ok: true, message: status }, { headers });
    }

    if (body.action === "save") {
      const seen = new Set<string>();
      const recipients: LookaheadRecipient[] = [];
      for (const item of body.recipients || []) {
        const email = String(item.email || "").trim().toLowerCase();
        if (!email) continue;
        if (!EMAIL.test(email)) throw new ItpWorkflowError(`"${email}" is not a valid email address.`, 400);
        if (seen.has(email)) continue;
        seen.add(email);
        recipients.push({ email, name: String(item.name || "").trim().slice(0, 120) || undefined });
      }
      if (recipients.length > 30) throw new ItpWorkflowError("The list is limited to 30 recipients.", 400);
      const enabled = Boolean(body.enabled);
      if (enabled && !recipients.length) throw new ItpWorkflowError("Add at least one recipient before switching the weekly email on.", 400);
      const existing = await getSettings(service, projectKey);
      const row = { project_key: projectKey, enabled, recipients, updated_at: new Date().toISOString(), updated_by: actor.email };
      const { error } = existing
        ? await service.from("project_lookahead_email_settings").update(row).eq("project_key", projectKey)
        : await service.from("project_lookahead_email_settings").insert(row);
      if (error) throw new ItpWorkflowError(error.message, 500);
      return NextResponse.json({ ok: true, message: enabled ? "Saved. The email will go out every Wednesday at midday UK time." : "Saved. The weekly email is switched off." }, { headers });
    }

    throw new ItpWorkflowError("Unknown action.", 400);
  } catch (error) {
    return fail(error, "The request could not be completed.");
  }
}
