import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { getServiceClient, getSignedInEmail } from "../../../src/lib/requireAdmin";
import { nextChaseAllowed, daysPastDue, CHASE_GAP_DAYS } from "../../../src/lib/ncrChase";
import { buildFindingsChaseEmail } from "../../../src/lib/auditChase";
import { writeNotification } from "../../../src/lib/notifications";
import { getSiteOrigin } from "../../../src/lib/inviteLinks";

export const dynamic = "force-dynamic";

const clean = (value: unknown) => String(value ?? "").trim();
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

// Sends ONE email to a named owner listing all of their overdue audit findings, and logs it on each finding.
// The recipient is always read from the database here, never taken from the browser, and an owner can be chased at most once every 7 days.
export async function POST(req: NextRequest) {
  const chaserEmail = await getSignedInEmail();
  if (!chaserEmail) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  let ownerName = "";
  try {
    ownerName = clean(((await req.json()) as { ownerName?: string }).ownerName);
  } catch {
    return NextResponse.json({ error: "Send the owner to chase." }, { status: 400 });
  }
  if (!ownerName) return NextResponse.json({ error: "Send the owner to chase." }, { status: 400 });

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

    const { data: findingRows, error: findingError } = await service
      .from("audit_findings")
      .select("id,audit_id,reference,category,status,due_date,owner")
      .ilike("owner", escapeLike(ownerName));
    if (findingError) return NextResponse.json({ error: "The findings could not be read." }, { status: 500 });

    const now = new Date();
    const late = (findingRows || []).filter((f) => {
      if (clean(f.status).toLowerCase() === "closed") return false;
      const days = daysPastDue(clean(f.due_date).slice(0, 10) || null, now);
      return days !== null && days > 0;
    });
    if (late.length === 0) return NextResponse.json({ error: `${ownerName} has no overdue findings.` }, { status: 400 });

    const { data: auditRows } = await service.from("audits").select("id,audit_number").in("id", Array.from(new Set(late.map((f) => f.audit_id))));
    const auditNumber = new Map((auditRows || []).map((a) => [a.id as string, clean(a.audit_number)]));

    const { data: lastRows, error: historyError } = await service
      .from("audit_finding_history")
      .select("created_at,actor")
      .in("finding_id", late.map((f) => f.id))
      .eq("event", "Chased")
      .order("created_at", { ascending: false })
      .limit(1);
    if (historyError) {
      return NextResponse.json({ error: "The finding history table is not set up yet. Run scripts/sql/audit_finding_history.sql in Supabase first." }, { status: 500 });
    }
    const last = (lastRows || [])[0];
    const waitUntil = nextChaseAllowed(last?.created_at);
    if (waitUntil) {
      const when = waitUntil.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
      return NextResponse.json({ error: `${ownerName} was already chased by ${clean(last?.actor) || "someone"} within the last ${CHASE_GAP_DAYS} days. You can chase again from ${when}.` }, { status: 429 });
    }

    const siteUrl = getSiteOrigin(req);
    if (!siteUrl) return NextResponse.json({ error: "The site address is not configured, so the email link cannot be built." }, { status: 500 });
    const itemPath = "/audits?tab=findings&view=open-findings";
    const email = buildFindingsChaseEmail({
      ownerName: clean(owner.name),
      chaserName,
      findings: late.map((f) => ({ audit_number: auditNumber.get(f.audit_id) || "-", reference: clean(f.reference), category: clean(f.category), due_date: clean(f.due_date).slice(0, 10) })),
      itemUrl: `${siteUrl}${itemPath}`,
      now,
    });

    // The configured sender may be a bare address or "Name <address>"; keep only the address so the sender name can show who chased.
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

    await service.from("audit_finding_history").insert(
      late.map((f) => ({ finding_id: f.id, event: "Chased", detail: `Reminder emailed to ${clean(owner.name)}`, actor: chaserName }))
    );
    await writeNotification({
      recipientEmail: ownerEmail,
      sourceModule: "Audits",
      title: `${late.length} overdue audit ${late.length === 1 ? "finding needs" : "findings need"} an update`,
      body: late.map((f) => `${auditNumber.get(f.audit_id) || ""} ${clean(f.reference)}`.trim()).slice(0, 5).join(", "),
      link: itemPath,
    });

    return NextResponse.json({ ok: true, ownerName: clean(owner.name), count: late.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The reminder could not be sent." }, { status: 500 });
  }
}
