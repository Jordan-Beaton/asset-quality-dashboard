// Chase email for an overdue or open NCR: pure functions (no database, no network) so they can be tested.

export const CHASE_GAP_DAYS = 7;
const DAY_MS = 86400000;

const escapeHtml = (value: string) =>
  String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function utcDay(value: Date | string) {
  const date = typeof value === "string" ? new Date(value.length <= 10 ? `${value}T00:00:00Z` : value) : value;
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Whole days past the due date: above 0 is overdue, 0 is due today, below 0 is still in date. Null when there is no due date. */
export function daysPastDue(dueDate: string | null | undefined, now: Date = new Date()): number | null {
  if (!dueDate) return null;
  const due = utcDay(dueDate);
  if (Number.isNaN(due)) return null;
  return Math.round((utcDay(now) - due) / DAY_MS);
}

/** When the next Chase is allowed, or null if one can be sent now. At most one Chase per item every CHASE_GAP_DAYS days. */
export function nextChaseAllowed(lastChase: string | Date | null | undefined, now: Date = new Date()): Date | null {
  if (!lastChase) return null;
  const last = new Date(lastChase);
  if (Number.isNaN(last.getTime())) return null;
  const next = new Date(last.getTime() + CHASE_GAP_DAYS * DAY_MS);
  return next.getTime() > now.getTime() ? next : null;
}

const longDate = (value: string | null | undefined) => {
  if (!value) return "No due date set";
  const date = new Date(value.length <= 10 ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

export type ChaseInput = {
  ncrNumber: string;
  title: string;
  severity: string;
  dueDate: string | null;
  ownerName: string;
  chaserName: string;
  itemUrl: string;
  now?: Date;
};

export function buildChaseEmail(input: ChaseInput): { subject: string; html: string } {
  const now = input.now || new Date();
  const late = daysPastDue(input.dueDate, now);
  const plural = (n: number) => (n === 1 ? "" : "s");
  let subject: string;
  let pastDueText: string;
  if (late !== null && late > 0) {
    subject = `Action needed: ${input.ncrNumber} is ${late} day${plural(late)} overdue`;
    pastDueText = `${late} day${plural(late)} overdue`;
  } else if (late !== null && late >= -7) {
    subject = late === 0 ? `Reminder: ${input.ncrNumber} is due today` : `Reminder: ${input.ncrNumber} is due in ${-late} day${plural(-late)}`;
    pastDueText = late === 0 ? "Due today" : `Due in ${-late} day${plural(-late)}`;
  } else {
    subject = `Reminder: ${input.ncrNumber} is still open`;
    pastDueText = late === null ? "No due date set" : "In date";
  }

  const cell = "padding:10px 12px;border:1px solid #D0D0CE;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#000000;";
  const label = "padding:10px 12px;border:1px solid #D0D0CE;background:#ECECE7;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;color:#53565A;width:130px;";
  const row = (name: string, value: string, strong = false, colour = "#000000") =>
    `<tr><td style="${label}">${escapeHtml(name)}</td><td style="${cell}${strong ? `font-weight:700;color:${colour};` : ""}">${value}</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#ECECE7;">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#ECECE7;padding:32px 16px;border-collapse:collapse;"><tr><td align="center">
<table cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:580px;border-collapse:collapse;">
<tr><td style="background-color:#005670;border-radius:14px 14px 0 0;padding:22px 32px;">
<p style="margin:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:700;color:#FFFFFF;letter-spacing:0.06em;text-transform:uppercase;">ENSHORE</p>
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;color:#63B1BC;letter-spacing:0.16em;text-transform:uppercase;">Integrated Management System</p></td></tr>
<tr><td style="background-color:#63B1BC;height:3px;font-size:0;line-height:0;">&zwnj;</td></tr>
<tr><td style="background-color:#FFFFFF;padding:28px 32px;border-left:1px solid #D0D0CE;border-right:1px solid #D0D0CE;">
<h1 style="margin:0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:20px;color:#005670;">Your NCR needs an update</h1>
<p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#000000;">Hi ${escapeHtml(input.ownerName || "there")},</p>
<p style="margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#53565A;">${escapeHtml(input.ncrNumber)} is still open and you are the named owner. Please update it, or tell us when it will be done.</p>
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse:collapse;">
${row("NCR", escapeHtml(input.ncrNumber), true)}
${row("Title", escapeHtml(input.title))}
${row("Severity", escapeHtml(input.severity || "-"))}
${row("Due date", escapeHtml(longDate(input.dueDate)))}
${row("Position", escapeHtml(pastDueText), true, late !== null && late > 0 ? "#F93822" : "#000000")}
</table>
<p style="margin:18px 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#000000;">What we need from you</p>
<ul style="margin:0 0 6px;padding-left:20px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#53565A;">
<li>Add the root cause and corrective action, or</li><li>Give a new due date with a reason, or</li><li>Close it if the work is complete and evidenced.</li></ul>
<table cellpadding="0" cellspacing="0" role="presentation" style="margin-top:22px;"><tr><td bgcolor="#005670" style="background:#005670;border-radius:10px;">
<a href="${escapeHtml(input.itemUrl)}" target="_blank" style="display:inline-block;padding:14px 30px;background:#005670;border-radius:10px;color:#FFFFFF !important;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;text-decoration:none;"><span style="color:#FFFFFF;">Open ${escapeHtml(input.ncrNumber)} in the IMS</span></a></td></tr></table>
<p style="margin:14px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#53565A;">If the button does not work, copy this link into your browser:<br /><a href="${escapeHtml(input.itemUrl)}" style="color:#005670;word-break:break-all;">${escapeHtml(input.itemUrl)}</a></p>
</td></tr>
<tr><td style="background-color:#ECECE7;border:1px solid #D0D0CE;border-top:none;border-radius:0 0 14px 14px;padding:16px 32px;text-align:center;">
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.6;color:#53565A;">Sent by ${escapeHtml(input.chaserName || "the Quality team")} from the Enshore IMS. This reminder is logged on the NCR. Reply to this email if you need help.</p></td></tr>
</table></td></tr></table></body></html>`;

  return { subject, html };
}
