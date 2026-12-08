// Chase email for an owner's overdue audit findings: one email per person listing all of theirs. Pure, so it can be tested.
import { daysPastDue } from "./ncrChase";

const escapeHtml = (value: string) =>
  String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const longDate = (value: string | null | undefined) => {
  if (!value) return "No due date";
  const date = new Date(value.length <= 10 ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

export type ChaseFinding = { audit_number: string; reference: string; category: string; due_date: string };

export type FindingsChaseInput = {
  ownerName: string;
  chaserName: string;
  findings: ChaseFinding[];
  itemUrl: string;
  now?: Date;
};

export function buildFindingsChaseEmail(input: FindingsChaseInput): { subject: string; html: string } {
  const now = input.now || new Date();
  const count = input.findings.length;
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const subject = `Action needed: ${count} audit ${plural(count, "finding is", "findings are")} overdue`;
  const cell = "padding:8px 10px;border:1px solid #D0D0CE;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#000000;";
  const head = "padding:8px 10px;border:1px solid #D0D0CE;background:#ECECE7;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;color:#53565A;text-align:left;";
  const sorted = [...input.findings].sort((a, b) => (daysPastDue(b.due_date, now) ?? 0) - (daysPastDue(a.due_date, now) ?? 0));
  const rows = sorted
    .map((f) => {
      const late = daysPastDue(f.due_date, now);
      return `<tr><td style="${cell}">${escapeHtml(f.audit_number)}</td><td style="${cell}">${escapeHtml(f.reference)}</td><td style="${cell}">${escapeHtml(f.category)}</td><td style="${cell}">${escapeHtml(longDate(f.due_date))}</td><td style="${cell}font-weight:700;color:#F93822;">${late !== null && late > 0 ? `${late} ${plural(late, "day", "days")} late` : "Overdue"}</td></tr>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#ECECE7;">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#ECECE7;padding:32px 16px;border-collapse:collapse;"><tr><td align="center">
<table cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:620px;border-collapse:collapse;">
<tr><td style="background-color:#005670;border-radius:14px 14px 0 0;padding:22px 32px;">
<p style="margin:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:700;color:#FFFFFF;letter-spacing:0.06em;text-transform:uppercase;">ENSHORE</p>
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;color:#63B1BC;letter-spacing:0.16em;text-transform:uppercase;">Integrated Management System</p></td></tr>
<tr><td style="background-color:#63B1BC;height:3px;font-size:0;line-height:0;">&zwnj;</td></tr>
<tr><td style="background-color:#FFFFFF;padding:28px 32px;border-left:1px solid #D0D0CE;border-right:1px solid #D0D0CE;">
<h1 style="margin:0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:20px;color:#005670;">${count} audit ${plural(count, "finding needs", "findings need")} an update</h1>
<p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#000000;">Hi ${escapeHtml(input.ownerName || "there")},</p>
<p style="margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#53565A;">You are the named owner of ${count === 1 ? "this audit finding" : "these audit findings"}, and the due date has passed.</p>
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse:collapse;"><tr><th style="${head}">Audit</th><th style="${head}">Finding</th><th style="${head}">Type</th><th style="${head}">Due</th><th style="${head}">Position</th></tr>${rows}</table>
<p style="margin:18px 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#000000;">What we need from you</p>
<ul style="margin:0 0 6px;padding-left:20px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#53565A;">
<li>Add the corrective action, or</li><li>Give a new due date with a reason, or</li><li>Close the finding if the work is complete and evidenced.</li></ul>
<table cellpadding="0" cellspacing="0" role="presentation" style="margin-top:22px;"><tr><td bgcolor="#005670" style="background:#005670;border-radius:10px;">
<a href="${escapeHtml(input.itemUrl)}" target="_blank" style="display:inline-block;padding:14px 30px;background:#005670;border-radius:10px;color:#FFFFFF !important;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;text-decoration:none;"><span style="color:#FFFFFF;">Open my findings in the IMS</span></a></td></tr></table>
<p style="margin:14px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#53565A;">If the button does not work, copy this link into your browser:<br /><a href="${escapeHtml(input.itemUrl)}" style="color:#005670;word-break:break-all;">${escapeHtml(input.itemUrl)}</a></p>
</td></tr>
<tr><td style="background-color:#ECECE7;border:1px solid #D0D0CE;border-top:none;border-radius:0 0 14px 14px;padding:16px 32px;text-align:center;">
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.6;color:#53565A;">Sent by ${escapeHtml(input.chaserName || "the Quality team")} from the Enshore IMS. This reminder is logged on each finding. Reply to this email if you need help.</p></td></tr>
</table></td></tr></table></body></html>`;

  return { subject, html };
}
