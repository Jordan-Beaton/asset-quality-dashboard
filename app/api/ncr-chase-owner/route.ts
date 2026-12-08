import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { getServiceClient, getSignedInEmail } from "../../../src/lib/requireAdmin";
import { nextChaseAllowed, daysPastDue, CHASE_GAP_DAYS } from "../../../src/lib/ncrChase";
import { buildNcrOwnerChaseEmail } from "../../../src/lib/ncrOwnerChase";
import { isOwnerNeeded } from "../../../src/lib/ncrOwnerView";
import { writeNotification } from "../../../src/lib/notifications";
import { getSiteOrigin } from "../../../src/lib/inviteLinks";

export const dynamic = "force-dynamic";

const clean = (value: unknown) => String(value ?? "").trim();
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

// Sends ONE email to a named owner listing all of their overdue NCRs that have not been chased in the last 7 days, and logs it on each NCR.
// The recipient is always read from the People register here, never taken from the browser. No escalation, no automatic repeat.
export async function POST(req: NextRequest) {
  const chaserEmail = await getSignedInEmail();
  if (!chaserEmail) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  let ownerName = "";
  try {
    ownerName = clean(((await req.json()) as { ownerName?: string }).ownerName);
  } catch {
    return NextResponse.json({ error: "Send the owner to chase." }, { status: 400 });
  }
  if (!ownerName || isOwnerNeeded(ownerName)) return NextResponse.json({ error: "Name one person as owner first, so the reminder reaches someone." }, { status: 400 });

  try {
    const service = getServiceClient();

    const { data: chaserRows } = await service.from("people").select("name,active,access_status").ilike("email", escapeLike(chaserEmail)).limit(1);
    const chaser = (chaserRows || [])[0];
    if (chaser && (chaser.active === false || clean(chaser.access_status).toLowerCase() === "deactivated")) {
      return NextResponse.json({ error: "Your account is deactivated." }, { status: 403 });
    }
    const chaserName = clean(chaser?.name) || chaserEmail;

    const { data: ownerRows } = await service.from("people").select("name,email,active,access_status").ilike("name", escapeLike(ownerName)).limit(1);
    const owner = (ownerRows || [])[0];
    const ownerEmail = clean(owner?.email);
    if (!owner || !ownerEmail.includes("@")) {
      return NextResponse.json({ error: `${ownerName} has no email address in the People register, so a reminder cannot be sent.` }, { status: 400 });
    }
    if (owner.active === false || clean(owner.access_status).toLowerCase() === "deactivated") {
      return NextResponse.json({ error: `${ownerName} is deactivated.` }, { status: 400 });
    }

    const { data: ncrRows, error: ncrError } = await service.from("ncrs").select("id,ncr_number,title,severity,status,owner,due_date").ilike("owner", escapeLike(ownerName));
    if (ncrError) return NextResponse.json({ error: "The NCRs could not be read." }, { status: 500 });

    const now = new Date();
    const late = (ncrRows || []).filter((n) => {
      if (clean(n.status).toLowerCase() === "closed") return false;
      const days = daysPastDue(clean(n.due_date).slice(0, 10) || null, now);
      return days !== null && days > 0;
    });
    if (late.length === 0) return NextResponse.json({ error: `${ownerName} has no overdue NCRs.` }, { status: 400 });

    const { data: historyRows, error: historyError } = await service
      .from("ncr_history")
      .select("ncr_id,created_at,actor")
      .in("ncr_id", late.map((n) => n.id))
      .eq("event", "Chased")
      .order("created_at", { ascending: false });
    if (historyError) {
      return NextResponse.json({ error: "The NCR history table is not set up yet. Run scripts/sql/ncr_history.sql in Supabase first." }, { status: 500 });
    }
    const lastByNcr = new Map<string, { created_at: string; actor: string }>();
    for (const row of historyRows || []) if (!lastByNcr.has(row.ncr_id)) lastByNcr.set(row.ncr_id, { created_at: row.created_at, actor: clean(row.actor) });

    const toChase = late.filter((n) => !nextChaseAllowed(lastByNcr.get(n.id)?.created_at, now));
    if (toChase.length === 0) {
      const newest = Array.from(lastByNcr.values()).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      const when = nextChaseAllowed(newest?.created_at, now)?.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
      return NextResponse.json(
        { error: `${ownerName}'s overdue NCRs were all chased within the last ${CHASE_GAP_DAYS} days${newest?.actor ? ` (by ${newest.actor})` : ""}. You can chase again from ${when || "next week"}.` },
        { status: 429 }
      );
    }

    const siteUrl = getSiteOrigin(req);
    if (!siteUrl) return NextResponse.json({ error: "The site address is not configured, so the email link cannot be built." }, { status: 500 });
    const itemPath = "/ncr-capa?view=register&group=owner&list=overdue";
    const email = buildNcrOwnerChaseEmail({
      ownerName: clean(owner.name),
      chaserName,
      ncrs: toChase.map((n) => ({ number: clean(n.ncr_number), title: clean(n.title), severity: clean(n.severity), due_date: clean(n.due_date).slice(0, 10) })),
      itemUrl: `${siteUrl}${itemPath}`,
      now,
    });

    const configuredFrom = process.env.DOCUMENT_NOTIFICATIONS_FROM_EMAIL ?? "documents@enshoresubsea.com";
    const from = configuredFrom.match(/<([^>]+)>/)?.[1] ?? configuredFrom.trim();
    const resend = new Resend(process.env.RESEND_API_KEY);
    const sent = await resend.emails.send({
      from: `${chaserName.replace(/[<>"]/g, "")} via Enshore IMS <${from}>`,
      to: [ownerEmail],
      replyTo: chaserEmail,
      subject: email.subject,
      html: email.html,
    });
    if (sent.error) return NextResponse.json({ error: `The email could not be sent: ${sent.error.message}` }, { status: 502 });

    await service.from("ncr_history").insert(toChase.map((n) => ({ ncr_id: n.id, event: "Chased", detail: `Reminder emailed to ${clean(owner.name)}`, actor: chaserName })));
    await writeNotification({
      recipientEmail: ownerEmail,
      sourceModule: "NCR",
      title: `${toChase.length} overdue ${toChase.length === 1 ? "NCR needs" : "NCRs need"} an update`,
      body: toChase.map((n) => clean(n.ncr_number)).slice(0, 6).join(", "),
      link: itemPath,
    });

    return NextResponse.json({ ok: true, ownerName: clean(owner.name), count: toChase.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The reminder could not be sent." }, { status: 500 });
  }
}
