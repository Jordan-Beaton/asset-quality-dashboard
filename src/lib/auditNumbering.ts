// Audit numbers and programme years. Pure functions (no database, no screen) so they can be tested.
// A number is PREFIX-YY-NNN (INT-26-002). When an audit that has not happened yet moves to another year it is renumbered for
// that year, in date order, but only when nothing else refers to it: a held audit, or one with findings, linked actions,
// linked NCRs or uploaded documents keeps its number so every reference to it stays true.

export type NumberingAudit = {
  id: string;
  audit_number: string;
  audit_date: string | null;
  audit_month: string | null;
  status: string;
};

export type AuditLinks = { findings: number; actions: number; files: number; linked: number };
export const NO_LINKS: AuditLinks = { findings: 0, actions: 0, files: 0, linked: 0 };

const NUMBER = /^([A-Z]+)-(\d{2})-(\d{3})$/;

export function parseAuditNumber(value: string): { prefix: string; yy: string; seq: number } | null {
  const m = NUMBER.exec((value || "").trim());
  return m ? { prefix: m[1], yy: m[2], seq: Number(m[3]) } : null;
}

export const formatAuditNumber = (prefix: string, yy: string, seq: number) => `${prefix}-${yy}-${String(seq).padStart(3, "0")}`;

/** The year an audit is scheduled in: its month, else its date. Null when it has neither. */
export function scheduledYear(audit: Pick<NumberingAudit, "audit_date" | "audit_month">): number | null {
  const source = (audit.audit_month || "").trim() || (audit.audit_date || "").trim();
  const year = Number(source.slice(0, 4));
  return Number.isInteger(year) && year >= 2000 ? year : null;
}

/** Whether an audit belongs to a programme year: scheduled in it, or with no schedule yet but numbered for it. */
export function auditInYear(audit: Pick<NumberingAudit, "audit_date" | "audit_month" | "audit_number">, year: number): boolean {
  const scheduled = scheduledYear(audit);
  if (scheduled !== null) return scheduled === year;
  return parseAuditNumber(audit.audit_number)?.yy === String(year).slice(-2);
}

/** Every year that has an audit, plus this year and next, newest first. */
export function programmeYears(audits: Array<Pick<NumberingAudit, "audit_date" | "audit_month" | "audit_number">>, thisYear: number): number[] {
  const years = new Set<number>([thisYear, thisYear + 1]);
  for (const audit of audits) {
    const y = scheduledYear(audit);
    if (y !== null) years.add(y);
    else {
      const n = parseAuditNumber(audit.audit_number);
      if (n) years.add(2000 + Number(n.yy));
    }
  }
  return [...years].sort((a, b) => b - a);
}

export type RenumberMove = { id: string; from: string; to: string };
export type RenumberBlocked = { id: string; number: string; reason: string };
export type RenumberPlan = { moves: RenumberMove[]; blocked: RenumberBlocked[] };

function blockedReason(audit: NumberingAudit, links: AuditLinks): string | null {
  if (audit.status !== "Planned" && audit.status !== "Overdue") return "it has been held or is under way";
  const reasons: string[] = [];
  if (links.findings) reasons.push(`${links.findings} finding${links.findings === 1 ? "" : "s"}`);
  if (links.actions) reasons.push(`${links.actions} linked action${links.actions === 1 ? "" : "s"}`);
  if (links.linked) reasons.push("linked NCRs or actions");
  if (links.files) reasons.push(`${links.files} document${links.files === 1 ? "" : "s"}`);
  return reasons.length ? `it has ${reasons.join(", ")}` : null;
}

const sortKey = (a: NumberingAudit) => `${(a.audit_month || "").trim() || (a.audit_date || "").slice(0, 7)}|${a.audit_date || ""}|${a.audit_number}`;

/**
 * Which audits should be renumbered because their number's year no longer matches the year they are scheduled in.
 * Each takes the lowest free number for its new year, in date order. Cancelled audits are left alone.
 */
export function planRenumber(audits: NumberingAudit[], links: Record<string, AuditLinks> = {}): RenumberPlan {
  const taken = new Map<string, Set<number>>();
  const candidates: Array<{ audit: NumberingAudit; prefix: string; yy: string }> = [];
  const blocked: RenumberBlocked[] = [];

  const mismatched = new Set<string>();
  for (const audit of audits) {
    if (audit.status === "Cancelled") continue;
    const parsed = parseAuditNumber(audit.audit_number);
    const year = scheduledYear(audit);
    if (!parsed || year === null) continue;
    const yy = String(year).slice(-2);
    if (parsed.yy === yy) continue;
    const reason = blockedReason(audit, links[audit.id] || NO_LINKS);
    if (reason) {
      blocked.push({ id: audit.id, number: audit.audit_number, reason });
      continue;
    }
    mismatched.add(audit.id);
    candidates.push({ audit, prefix: parsed.prefix, yy });
  }

  for (const audit of audits) {
    if (mismatched.has(audit.id)) continue;
    const parsed = parseAuditNumber(audit.audit_number);
    if (!parsed) continue;
    const key = `${parsed.prefix}-${parsed.yy}`;
    taken.set(key, (taken.get(key) || new Set<number>()).add(parsed.seq));
  }

  const moves: RenumberMove[] = [];
  const groups = new Map<string, typeof candidates>();
  for (const c of candidates) groups.set(`${c.prefix}-${c.yy}`, [...(groups.get(`${c.prefix}-${c.yy}`) || []), c]);
  for (const [key, group] of groups) {
    const used = taken.get(key) || new Set<number>();
    let next = 1;
    for (const c of group.sort((a, b) => sortKey(a.audit).localeCompare(sortKey(b.audit)))) {
      while (used.has(next)) next += 1;
      used.add(next);
      moves.push({ id: c.audit.id, from: c.audit.audit_number, to: formatAuditNumber(c.prefix, c.yy, next) });
    }
  }
  return { moves, blocked };
}
