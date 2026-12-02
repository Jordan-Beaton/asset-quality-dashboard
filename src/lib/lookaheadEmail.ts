import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { todayLondon } from "./itpWorkflow";

// Weekly eight-week inspection lookahead for the client. Mirrors the Project Reports annex (live NOI points plus the manual
// inspections marked client visible, 8 ISO weeks from this Monday) and sends it as a PDF with a short summary. Cancelled
// inspections are left out. All dates are plain YYYY-MM-DD strings so the server's time zone cannot shift a day.

export type LookaheadRecipient = { email: string; name?: string };
export type LookaheadSettings = {
  project_key: string;
  enabled: boolean;
  recipients: LookaheadRecipient[];
  send_weekday: number;
  send_hour: number;
  last_sent_on: string | null;
  last_sent_at: string | null;
  last_status: string | null;
  last_checked_at?: string | null;
  last_check_note?: string | null;
  updated_at?: string | null;
  updated_by?: string | null;
};

export type LookaheadRecord = {
  packageName: string;
  supplier: string;
  itpReference: string;
  activity: string;
  type: string;
  date: string;
  noi: string;
  location: string;
  hours: string;
  status: string;
};

export const PROJECTS: Record<string, { label: string }> = { "wadden-sea": { label: "Wadden Sea" } };

const DAY_MS = 86_400_000;
const parseIso = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const toIso = (date: Date) => date.toISOString().slice(0, 10);
export const addIsoDays = (iso: string, days: number) => toIso(new Date(parseIso(iso).getTime() + days * DAY_MS));
export const mondayOf = (iso: string) => { const dow = parseIso(iso).getUTCDay() || 7; return addIsoDays(iso, 1 - dow); };
const longDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(parseIso(iso));
const shortDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(parseIso(iso));

export function londonNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
  const weekdayName = parts.find((p) => p.type === "weekday")?.value || "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const weekday = ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[weekdayName] || 1;
  return { date: todayLondon(now), weekday, hour };
}

export function lookaheadWindow(today = todayLondon()) {
  const start = mondayOf(today);
  return { start, end: addIsoDays(start, 55), weeks: Array.from({ length: 8 }, (_, i) => addIsoDays(start, i * 7)) };
}

const clean = (value: unknown) => String(value ?? "").trim();

export async function loadLookaheadRecords(service: SupabaseClient, projectKey: string, window = lookaheadWindow()): Promise<LookaheadRecord[]> {
  const [points, itps, details, manual] = await Promise.all([
    service.from("project_noi_points").select("id,itp_id,section_number,activity_description,intervention_type,planned_date,noi_number,status").eq("project_key", projectKey).gte("planned_date", window.start).lte("planned_date", window.end),
    service.from("project_itps").select("id,document_number,supplier,scope,package_name").eq("project_key", projectKey),
    service.from("project_noi_attendees").select("point_id,location,duration").eq("project_key", projectKey),
    service.from("project_manual_inspections").select("id,title,itp_reference,supplier,intervention_type,inspection_date,duration,location,status,noi_number").eq("project_key", projectKey).eq("client_visible", true).gte("inspection_date", window.start).lte("inspection_date", window.end),
  ]);
  if (points.error) throw new Error(`The NOI points could not be read: ${points.error.message}`);
  if (itps.error) throw new Error(`The ITPs could not be read: ${itps.error.message}`);
  if (details.error) throw new Error(`The inspection details could not be read: ${details.error.message}`);
  if (manual.error) throw new Error(`The manual inspections could not be read: ${manual.error.message}`);

  const byId = new Map((itps.data || []).map((itp) => [String(itp.id), itp]));
  const detailByPoint = new Map((details.data || []).map((d) => [String(d.point_id), d]));
  const byNumber = new Map((itps.data || []).map((itp) => [clean(itp.document_number).toLowerCase(), itp]));
  const records: LookaheadRecord[] = [];
  for (const point of points.data || []) {
    const itp = byId.get(String(point.itp_id));
    const detail = detailByPoint.get(String(point.id));
    records.push({
      packageName: clean(itp?.package_name), supplier: clean(itp?.supplier), itpReference: clean(itp?.document_number),
      activity: `${point.section_number ? `${point.section_number} · ` : ""}${point.activity_description || "Inspection activity"}`,
      type: clean(point.intervention_type), date: clean(point.planned_date).slice(0, 10), noi: clean(point.noi_number),
      location: clean(detail?.location), hours: clean(detail?.duration), status: clean(point.status) || "Planned",
    });
  }
  for (const row of manual.data || []) {
    const itp = row.itp_reference ? byNumber.get(clean(row.itp_reference).toLowerCase()) : undefined;
    records.push({
      packageName: clean(itp?.package_name), supplier: clean(itp?.supplier) || clean(row.supplier), itpReference: clean(row.itp_reference),
      activity: clean(row.title) || "Inspection activity", type: clean(row.intervention_type), date: clean(row.inspection_date).slice(0, 10),
      noi: clean(row.noi_number), location: clean(row.location), hours: clean(row.duration), status: clean(row.status) || "Planned",
    });
  }
  return records
    .filter((r) => r.date && !/cancelled/i.test(r.status))
    .sort((a, b) => a.date.localeCompare(b.date) || a.supplier.localeCompare(b.supplier) || a.activity.localeCompare(b.activity));
}

export function summarise(records: LookaheadRecord[], window = lookaheadWindow()) {
  const has = (r: LookaheadRecord, t: string) => r.type.toUpperCase().split("/").map((s) => s.trim()).includes(t);
  return {
    total: records.length,
    hold: records.filter((r) => has(r, "H")).length,
    witness: records.filter((r) => has(r, "W")).length,
    noiOutstanding: records.filter((r) => !r.noi && !/completed/i.test(r.status)).length,
    perWeek: window.weeks.map((week) => ({ week, count: records.filter((r) => r.date >= week && r.date <= addIsoDays(week, 6)).length })),
  };
}

export function buildLookaheadPdf(projectLabel: string, records: LookaheadRecord[], window = lookaheadWindow()): Buffer {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;

  doc.setFillColor(0, 86, 112);
  doc.rect(0, 0, pageWidth, 24, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text(`${projectLabel.toUpperCase()} PROJECT`, margin, 11);
  doc.setFontSize(10);
  doc.text("Eight-Week Inspection Lookahead", margin, 18);
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(15);
  doc.text("Eight-Week Inspection Lookahead", margin, 34);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(83, 86, 90);
  doc.text(`${longDate(window.start)} to ${longDate(window.end)} | ${records.length} planned inspection${records.length === 1 ? "" : "s"}`, margin, 41);
  doc.text("Source: Enshore IMS NOI register", pageWidth - margin, 41, { align: "right" });

  if (!records.length) {
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text("There are no scheduled inspections planned in this eight-week window.", margin, 56);
  } else {
    autoTable(doc, {
      startY: 47,
      theme: "grid",
      margin: { left: margin, right: margin, bottom: 15 },
      head: [["Supplier", "Task / ITP Activity", "Inspection Type", "Date", "NOI", "Location", "Time / Duration"]],
      body: records.map((r) => [r.supplier, r.activity, r.type || "-", longDate(r.date), r.noi || "-", r.location || "-", r.hours || "-"]),
      headStyles: { fillColor: [0, 86, 112], textColor: [255, 255, 255], fontStyle: "bold" },
      styles: { fontSize: 7.2, cellPadding: 1.8, textColor: [0, 0, 0], lineColor: [208, 208, 206], lineWidth: 0.2, valign: "middle" },
      alternateRowStyles: { fillColor: [236, 236, 231] },
      columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 78 }, 2: { cellWidth: 24 }, 3: { cellWidth: 34 }, 4: { cellWidth: 18, halign: "center" }, 5: { cellWidth: 48 }, 6: { cellWidth: 35, halign: "center" } },
    });

    doc.addPage();
    doc.setFillColor(0, 86, 112);
    doc.rect(0, 0, pageWidth, 20, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text("Eight-Week Timeline", margin, 13);
    autoTable(doc, {
      startY: 27,
      theme: "grid",
      margin: { left: margin, right: margin, bottom: 15 },
      head: [["Task / Inspection", ...window.weeks.map((week, i) => `W${i + 1}\nW/C ${shortDate(week)}`)]],
      body: records.map((r) => [`${r.supplier ? `${r.supplier} - ` : ""}${r.activity}`, ...window.weeks.map((week) => (r.date >= week && r.date <= addIsoDays(week, 6) ? "INSPECTION" : ""))]),
      headStyles: { fillColor: [0, 86, 112], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" },
      styles: { fontSize: 7.2, cellPadding: 2, textColor: [0, 0, 0], lineColor: [208, 208, 206], lineWidth: 0.2, valign: "middle", halign: "center" },
      columnStyles: { 0: { cellWidth: 72, halign: "left" } },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index > 0 && data.cell.raw === "INSPECTION") {
          data.cell.styles.fillColor = [245, 158, 11];
          data.cell.styles.textColor = [120, 53, 15];
          data.cell.styles.fontStyle = "bold";
        }
      },
    });
  }

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(208, 208, 206);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(83, 86, 90);
    doc.text(`${projectLabel} | Eight-Week Inspection Lookahead`, margin, pageHeight - 6);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 6, { align: "right" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function buildLookaheadHtml(projectLabel: string, records: LookaheadRecord[], window = lookaheadWindow(), isTest = false) {
  const s = summarise(records, window);
  const font = "font-family:Arial,Helvetica,sans-serif;";
  const tile = (label: string, value: number, colour: string) => `<td width="33%" style="padding:0 4px"><div style="background:#ECECE7;border-radius:10px;padding:14px 8px;text-align:center;border-top:4px solid ${colour}"><div style="${font}font-size:28px;line-height:32px;font-weight:700;color:#000000">${value}</div><div style="${font}font-size:12px;color:#53565A;margin-top:2px">${label}</div></div></td>`;
  const busiest = Math.max(1, ...s.perWeek.map((w) => w.count));
  const weekRow = (w: { week: string; count: number }, i: number) => {
    const pct = w.count ? Math.max(6, Math.round((w.count / busiest) * 100)) : 0;
    return `<tr><td width="96" style="${font}font-size:13px;color:#53565A;padding:5px 12px 5px 0;width:96px;white-space:nowrap">W${i + 1}&nbsp;·&nbsp;${esc(shortDate(w.week)).replace(/ /g, "&nbsp;")}</td><td style="padding:5px 0"><div style="background:#ECECE7;border-radius:6px;height:14px"><div style="background:#005670;border-radius:6px;height:14px;width:${pct}%"></div></div></td><td width="28" style="${font}font-size:13px;font-weight:700;color:#000000;padding:5px 0 5px 12px;width:28px;text-align:right">${w.count || "–"}</td></tr>`;
  };
  const typePill = (t: string) => t ? `<span style="${font}font-size:11px;font-weight:700;color:#ffffff;background:${/H/i.test(t) ? "#F93822" : "#005670"};border-radius:10px;padding:2px 8px">${esc(t)}</span>` : "";
  const next = records.slice(0, 6).map((r) => `<tr><td style="${font}font-size:13px;color:#53565A;padding:8px 12px 8px 0;border-top:1px solid #D0D0CE;white-space:nowrap;vertical-align:top">${esc(shortDate(r.date))}</td><td style="${font}font-size:13px;color:#000000;padding:8px 8px 8px 0;border-top:1px solid #D0D0CE;vertical-align:top"><strong>${esc(r.supplier || r.packageName || "Inspection")}</strong><br><span style="color:#53565A">${esc(r.activity)}</span></td><td style="padding:8px 0;border-top:1px solid #D0D0CE;text-align:right;vertical-align:top">${typePill(r.type)}</td></tr>`).join("");
  const more = records.length > 6 ? `<p style="${font}font-size:12px;color:#53565A;margin:8px 0 0">and ${records.length - 6} more in the attached PDF.</p>` : "";
  const heading = (text: string) => `<div style="${font}font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#005670;margin:26px 0 10px">${text}</div>`;
  const body = records.length
    ? `<p style="${font}font-size:15px;line-height:1.5;color:#000000;margin:0 0 18px">Please find attached the eight-week inspection lookahead for <strong>${esc(projectLabel)}</strong>, covering <strong>${esc(longDate(window.start))}</strong> to <strong>${esc(longDate(window.end))}</strong>.</p>
       <table role="presentation" width="100%" style="border-collapse:collapse;margin:0 -4px"><tr>${tile("Inspections planned", s.total, "#005670")}${tile("Hold points", s.hold, "#F93822")}${tile("Witness points", s.witness, "#FFAD00")}</tr></table>
       ${heading("Week by week")}
       <table role="presentation" width="100%" style="border-collapse:collapse">${s.perWeek.map(weekRow).join("")}</table>
       ${heading("Coming up next")}
       <table role="presentation" width="100%" style="border-collapse:collapse">${next}</table>${more}`
    : `<p style="${font}font-size:15px;line-height:1.5;color:#000000;margin:0 0 18px">Please find attached the eight-week inspection lookahead for <strong>${esc(projectLabel)}</strong>.</p>
       <div style="background:#ECECE7;border-radius:10px;padding:18px 20px;border-left:4px solid #005670;${font}font-size:15px;color:#000000"><strong>There are no scheduled inspections planned</strong><br><span style="color:#53565A;font-size:13px">${esc(longDate(window.start))} to ${esc(longDate(window.end))}</span></div>`;
  return `<div style="background:#ECECE7;padding:24px 12px"><div style="max-width:620px;margin:0 auto">
    <div style="background:#005670;color:#ffffff;padding:22px 28px;border-radius:14px 14px 0 0"><div style="${font}font-size:12px;letter-spacing:.1em;text-transform:uppercase;opacity:.85">Enshore Subsea</div><div style="${font}font-size:22px;font-weight:700;margin-top:4px">${esc(projectLabel)}</div><div style="${font}font-size:14px;margin-top:2px">Eight-week inspection lookahead · w/c ${esc(shortDate(window.start))}</div></div>
    <div style="background:#ffffff;padding:26px 28px 22px;border-radius:0 0 14px 14px">
      ${isTest ? `<p style="${font}margin:0 0 16px;padding:9px 12px;background:#ECECE7;border-radius:8px;font-size:13px;color:#000000"><strong>Test send.</strong> Only you received this. Nothing has gone to the client.</p>` : ""}
      ${body}
      <p style="${font}font-size:12px;line-height:1.5;color:#53565A;margin:26px 0 0;padding-top:14px;border-top:1px solid #D0D0CE">Dates come from the Enshore IMS and may change. This email is sent automatically every Wednesday. To be added or removed, please contact Enshore Subsea.</p>
    </div></div></div>`;
}

export async function sendLookahead(service: SupabaseClient, args: { projectKey: string; to: LookaheadRecipient[]; isTest?: boolean }): Promise<{ sent: number; records: number }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.DOCUMENT_NOTIFICATIONS_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("Email is not configured on this environment.");
  if (!args.to.length) throw new Error("There is nobody to send it to.");
  const label = PROJECTS[args.projectKey]?.label || args.projectKey;
  const window = lookaheadWindow();
  const records = await loadLookaheadRecords(service, args.projectKey, window);
  const pdf = buildLookaheadPdf(label, records, window);
  const result = await new Resend(apiKey).emails.send({
    from,
    to: args.to.map((r) => r.email),
    subject: `${args.isTest ? "[TEST] " : ""}${label} eight-week inspection lookahead · w/c ${shortDate(window.start)}`,
    html: buildLookaheadHtml(label, records, window, args.isTest),
    attachments: [{ filename: `${args.projectKey}-8-week-lookahead-${window.start}.pdf`, content: pdf }],
  });
  if (result.error) throw new Error(result.error.message || "The email could not be sent.");
  return { sent: args.to.length, records: records.length };
}

export async function getSettings(service: SupabaseClient, projectKey: string): Promise<LookaheadSettings | null> {
  const { data, error } = await service.from("project_lookahead_email_settings").select("*").eq("project_key", projectKey).maybeSingle();
  if (error) throw new Error(`The weekly lookahead email needs its one-off database setup (scripts/sql/project_lookahead_email.sql). ${error.message}`);
  if (!data) return null;
  return { ...data, recipients: Array.isArray(data.recipients) ? data.recipients : [] } as LookaheadSettings;
}

// Called by the scheduler at 11:00 and 12:00 UTC on Wednesdays, so one of them is midday UK time whether the clocks are on GMT or
// BST. It sends once on the chosen weekday, from the chosen hour, and never twice on the same UK date.
export async function runWeeklyLookahead(service: SupabaseClient, opts: { dry?: boolean; force?: boolean } = {}) {
  const results: Array<{ project: string; outcome: string }> = [];
  const now = londonNow();
  for (const projectKey of Object.keys(PROJECTS)) {
    const settings = await getSettings(service, projectKey);
    if (!settings) { results.push({ project: projectKey, outcome: "No settings row yet." }); continue; }
    if (!settings.enabled && !opts.force) { results.push({ project: projectKey, outcome: "Switched off." }); continue; }
    if (!opts.force) {
      if (now.weekday !== settings.send_weekday) { results.push({ project: projectKey, outcome: "Not the send day." }); continue; }
      if (now.hour < settings.send_hour) { results.push({ project: projectKey, outcome: "Too early; a later run will send it." }); continue; }
      if (settings.last_sent_on === now.date) { results.push({ project: projectKey, outcome: "Already sent today." }); continue; }
    }
    if (!settings.recipients.length) { results.push({ project: projectKey, outcome: "No recipients." }); continue; }
    if (opts.dry) { results.push({ project: projectKey, outcome: `Would send to ${settings.recipients.map((r) => r.email).join(", ")}.` }); continue; }
    try {
      const sent = await sendLookahead(service, { projectKey, to: settings.recipients });
      await service.from("project_lookahead_email_settings").update({ last_sent_on: now.date, last_sent_at: new Date().toISOString(), last_status: `Sent to ${sent.sent} recipient${sent.sent === 1 ? "" : "s"} with ${sent.records} inspection${sent.records === 1 ? "" : "s"}.` }).eq("project_key", projectKey);
      results.push({ project: projectKey, outcome: `Sent to ${sent.sent}.` });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The email could not be sent.";
      await service.from("project_lookahead_email_settings").update({ last_status: `Failed: ${message}` }).eq("project_key", projectKey);
      results.push({ project: projectKey, outcome: `Failed: ${message}` });
    }
  }
  if (!opts.dry) {
    // Written down so the card can show that the schedule ran and what it decided. Skipped quietly if the columns are not added yet.
    for (const item of results) {
      try {
        await service.from("project_lookahead_email_settings").update({ last_checked_at: new Date().toISOString(), last_check_note: item.outcome }).eq("project_key", item.project);
      } catch { /* the note is a convenience */ }
    }
  }
  return { londonDate: now.date, londonHour: now.hour, results };
}
