import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { createClient as createServerClient } from "../../../../src/lib/supabase/server";
import { buildPackUrl } from "../../../../src/lib/inspectionPack";
import { describePack, ensureStoredPack } from "../../../../src/lib/inspectionPackStorage";
import { buildInspectionEmailHtml } from "../../../../src/lib/inspectionRecordEmail";
import { formatNoiRefs } from "../../../../src/lib/inspectionNoi";
import { resolveActor } from "../../../../src/lib/itpWorkflowServer";

const STORAGE_BUCKET = "project-documents";

type Recipient = { name: string; email: string };
type PointSnapshot = { id: string; section_number: string; noi_number?: string; activity_description: string; intervention_type: string };

export const maxDuration = 300;

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Inspection records service is not configured.");
  return createClient(url, key);
}

async function requireAuth() {
  const supabase = await createServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

// POST /api/projects/inspection-records
// Body: { action: "notify", recordId: string }
export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const body = await request.json() as { action?: string; recordId?: string };
    const recordId = String(body.recordId || "").trim();
    if (!recordId) return NextResponse.json({ error: "recordId is required." }, { status: 400 });

    const supabase = serviceClient();

    // A signed six-month link to the record's document pack (all files in one ZIP).
    if (body.action === "pack-link") {
      const { count } = await supabase.from("inspection_record_files").select("id", { count: "exact", head: true }).eq("record_id", recordId);
      if (!count) return NextResponse.json({ error: "There are no files on this record yet." }, { status: 404 });
      return NextResponse.json({ url: buildPackUrl(new URL(request.url).origin, recordId) });
    }

    // Removes a record with its files (from storage too), notification history and the record itself. Admin or Manager only.
    if (body.action === "delete") {
      let actor;
      try {
        actor = await resolveActor(supabase);
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Sign in to continue." }, { status: 401 });
      }
      if (!actor.isAdmin && !actor.isManager) return NextResponse.json({ error: "Only an Admin or Manager can delete an inspection record." }, { status: 403 });
      const { data: existing } = await supabase.from("inspection_records").select("id").eq("id", recordId).maybeSingle();
      if (!existing) return NextResponse.json({ error: "That record no longer exists." }, { status: 404 });
      const { data: fileRows } = await supabase.from("inspection_record_files").select("file_path").eq("record_id", recordId);
      const paths = (fileRows || []).map((row: { file_path: string | null }) => row.file_path).filter(Boolean) as string[];
      if (paths.length) await supabase.storage.from(STORAGE_BUCKET).remove(paths);
      await supabase.from("inspection_record_notifications").delete().eq("record_id", recordId);
      await supabase.from("inspection_record_files").delete().eq("record_id", recordId);
      const { error: deleteError } = await supabase.from("inspection_records").delete().eq("id", recordId);
      if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });
      return NextResponse.json({ ok: true, files: paths.length });
    }

    // Load record + files
    const { data: record, error: recErr } = await supabase
      .from("inspection_records")
      .select("*, inspection_record_files(*)")
      .eq("id", recordId)
      .maybeSingle();

    if (recErr || !record) return NextResponse.json({ error: recErr?.message || "Record not found." }, { status: 404 });

    const recipients: Recipient[] = Array.isArray(record.recipients) ? record.recipients : [];
    if (!recipients.length) return NextResponse.json({ error: "No recipients on this record." }, { status: 400 });

    const resendApiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.DOCUMENT_NOTIFICATIONS_FROM_EMAIL;
    if (!resendApiKey || !fromEmail) return NextResponse.json({ error: "Email delivery is not configured." }, { status: 500 });

    // Resolve ITP info from the first point snapshot's id
    const points: PointSnapshot[] = Array.isArray(record.point_snapshots) ? record.point_snapshots : [];
    let itpNumber = "—";
    let itpTitle = "—";
    let supplier = "—";

    if (points.length > 0) {
      // Points from a manual inspection (Overall Inspections) are stored as "manual-<id>".
      const pointIds = points.map((p) => p.id).filter((id) => !String(id).startsWith("manual-"));
      const manualIds = points.map((p) => String(p.id)).filter((id) => id.startsWith("manual-")).map((id) => id.slice(7));
      const { data: noiRows } = pointIds.length
        ? await supabase.from("project_noi_points").select("itp_id").in("id", pointIds)
        : { data: [] as Array<{ itp_id: string | null }> };

      const itpIds = Array.from(new Set((noiRows || []).map((r: { itp_id: string | null }) => r.itp_id).filter(Boolean))) as string[];
      if (itpIds.length > 0) {
        const { data: itps } = await supabase
          .from("project_itps")
          .select("document_number, title, supplier")
          .in("id", itpIds);

        const unique = (values: Array<string | null | undefined>) => Array.from(new Set(values.map((v) => String(v || "").trim()).filter(Boolean))).join(", ") || "—";
        if (itps && itps.length) {
          itpNumber = unique(itps.map((i: { document_number: string | null }) => i.document_number));
          itpTitle = unique(itps.map((i: { title: string | null }) => i.title));
          supplier = unique(itps.map((i: { supplier: string | null }) => i.supplier));
        }
      }
      if (manualIds.length && itpNumber === "—") {
        const { data: manualRows } = await supabase.from("project_manual_inspections").select("itp_reference, supplier").in("id", manualIds);
        const pick = (values: Array<string | null | undefined>) => Array.from(new Set(values.map((v) => String(v || "").trim()).filter(Boolean))).join(", ") || "—";
        if (manualRows && manualRows.length) {
          itpNumber = pick(manualRows.map((m: { itp_reference: string | null }) => m.itp_reference));
          supplier = pick(manualRows.map((m: { supplier: string | null }) => m.supplier));
        }
      }
    }

    // The files go out as a ZIP (split only when a ZIP would exceed the storage upload limit), linked
    // with six-month links on the storage domain rather than one link per file.
    const files: Array<{ file_name: string; file_path: string; file_size: number | null; uploaded_at?: string | null }> = record.inspection_record_files || [];
    const packs = files.length ? await ensureStoredPack(supabase, recordId, String(record.noi_number), files) : [];
    const partOf = new Map<string, number>();
    packs.forEach((pack, index) => pack.files.forEach((name) => { if (!partOf.has(name)) partOf.set(name, index + 1); }));
    const fileList = files
      .slice()
      .sort((a, b) => String(a.uploaded_at || "").localeCompare(String(b.uploaded_at || "")))
      .map((file) => ({ name: file.file_name, size: file.file_size, part: partOf.get(file.file_name) }));

    const resend = new Resend(resendApiKey);
    const toEmails = recipients.map(r => r.email).filter(e => e.includes("@"));
    const toNames = recipients.map(r => r.name).filter(Boolean).join(", ");

    const result = await resend.emails.send({
      from: fromEmail,
      to: toEmails,
      subject: `Inspection records — ${formatNoiRefs(record.noi_number)} (${itpNumber})`,
      html: buildInspectionEmailHtml({
        noiNumber: record.noi_number,
        itpNumber,
        itpTitle,
        supplier,
        points,
        notes: record.notes || null,
        files: fileList,
        packs,
        summary: describePack(packs),
      }),
    });

    if (result.error) throw new Error(result.error.message);

    await supabase.from("inspection_record_notifications").insert({
      record_id: recordId,
      sent_to: recipients,
      sent_at: new Date().toISOString(),
      resend_message_id: result.data?.id || null,
      sent_by_email: user.email || null,
    });

    await supabase.from("inspection_records").update({
      last_notified_at: new Date().toISOString(),
      last_notified_to: toNames,
    }).eq("id", recordId);

    return NextResponse.json({ ok: true, id: result.data?.id });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to send notification." },
      { status: 500 }
    );
  }
}
