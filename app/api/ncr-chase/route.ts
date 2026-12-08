import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { getServiceClient, getSignedInEmail } from "../../../src/lib/requireAdmin";
import { buildChaseEmail, nextChaseAllowed, CHASE_GAP_DAYS } from "../../../src/lib/ncrChase";
import { writeNotification } from "../../../src/lib/notifications";
import { getSiteOrigin } from "../../../src/lib/inviteLinks";

export const dynamic = "force-dynamic";

const clean = (value: unknown) => String(value ?? "").trim();
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

// Sends one reminder email to the named owner of an open NCR, and logs it on the NCR.
// The recipient is always read from the database here, never taken from the browser, and an NCR can be chased at most once every 7 days.
export async function POST(req: NextRequest) {
  const chaserEmail = await getSignedInEmail();
  if (!chaserEmail) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  let ncrId = "";
  try {
    ncrId = clean(((await req.json()) as { ncrId?: string }).ncrId);
  } catch {
    return NextResponse.json({ error: "Send the NCR to chase." }, { status: 400 });
  }
  if (!ncrId) return NextResponse.json({ error: "Send the NCR to chase." }, { status: 400 });

  try {
    const service = getServiceClient();

    const { data: chaserRows } = await service.from("people").select("name,active,access_status").ilike("email", escapeLike(chaserEmail)).limit(1);
    const chaser = (chaserRows || [])[0];
    if (chaser && (chaser.active === false || clean(chaser.access_status).toLowerCase() === "deactivated")) {
      return NextResponse.json({ error: "Your account is deactivated." }, { status: 403 });
    }
    const chaserName = clean(chaser?.name) || chaserEmail;

    const { data: ncr, error: ncrError } = await service
      .from("ncrs")
      .select("id,ncr_number,title,severity,status,owner,due_date")
      .eq("id", ncrId)
      .maybeSingle();
    if (ncrError || !ncr) return NextResponse.json({ error: "That NCR could not be found." }, { status: 404 });
    if (clean(ncr.status).toLowerCase() === "closed") return NextResponse.json({ error: "That NCR is already closed." }, { status: 400 });

    const ownerName = clean(ncr.owner);
    const { data: ownerRows } = ownerName
      ? await service.from("people").select("name,email,active,access_status").ilike("name", escapeLike(ownerName)).limit(1)
      : { data: [] as Array<{ name: string; email: string | null; active: boolean | null; access_status: string | null }> };
    const owner = (ownerRows || [])[0];
    const ownerEmail = clean(owner?.email);
    if (!owner || !ownerEmail.includes("@")) {
      return NextResponse.json({ error: "This NCR has no named owner with an email address on file. Name a person first." }, { status: 400 });
    }
    if (owner.active === false || clean(owner.access_status).toLowerCase() === "deactivated") {
      return NextResponse.json({ error: `${ownerName} is deactivated. Name a current owner first.` }, { status: 400 });
    }

    const { data: lastRows, error: historyError } = await service
      .from("ncr_history")
      .select("created_at,actor")
      .eq("ncr_id", ncrId)
      .eq("event", "Chased")
      .order("created_at", { ascending: false })
      .limit(1);
    if (historyError) {
      return NextResponse.json({ error: "The NCR history table is not set up yet. Run scripts/sql/ncr_history.sql in Supabase first." }, { status: 500 });
    }
    const last = (lastRows || [])[0];
    const waitUntil = nextChaseAllowed(last?.created_at);
    if (waitUntil) {
      const when = waitUntil.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
      return NextResponse.json(
        { error: `Already chased by ${clean(last?.actor) || "someone"} within the last ${CHASE_GAP_DAYS} days. You can chase again from ${when}.` },
        { status: 429 }
      );
    }

    const siteUrl = getSiteOrigin(req);
    if (!siteUrl) return NextResponse.json({ error: "The site address is not configured, so the email link cannot be built." }, { status: 500 });
    const itemPath = `/ncr-capa?view=register&selected=${encodeURIComponent(ncrId)}`;
    const email = buildChaseEmail({
      ncrNumber: clean(ncr.ncr_number) || "NCR",
      title: clean(ncr.title),
      severity: clean(ncr.severity),
      dueDate: clean(ncr.due_date) || null,
      ownerName: clean(owner.name),
      chaserName,
      itemUrl: `${siteUrl}${itemPath}`,
    });

    // The env var may be a bare address or "Name <address>"; keep only the address so the sender name can show who chased.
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

    await service.from("ncr_history").insert([{ ncr_id: ncrId, event: "Chased", detail: `Reminder emailed to ${clean(owner.name)}`, actor: chaserName }]);
    await writeNotification({
      recipientEmail: ownerEmail,
      sourceModule: "NCR",
      title: `${clean(ncr.ncr_number)} needs an update`,
      body: clean(ncr.title),
      link: itemPath,
    });

    return NextResponse.json({ ok: true, ownerName: clean(owner.name) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The reminder could not be sent." }, { status: 500 });
  }
}
