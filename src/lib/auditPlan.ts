// The audit programme read as a plan against reality: pure functions (no database, no screen) so they can be tested.

export type PlanAudit = {
  id: string;
  audit_number: string;
  title: string;
  audit_type: string;
  lead_auditor: string;
  audit_date: string;
  audit_month: string; // "YYYY-MM" or empty
  /** The effective status the programme already shows (Planned, In Progress, Completed, Overdue, Cancelled). */
  status: string;
  findingsTotal: number;
};

export type PlanState = "held" | "flag" | "over" | "progress" | "plan" | "cancelled";

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * held      = completed
 * flag      = still marked Overdue, but the audit date has passed and findings are recorded, so it was almost certainly held
 * over      = overdue and nothing to show it happened
 * progress  = in progress
 * plan      = still to do
 */
export function planState(audit: PlanAudit, today: Date = new Date()): PlanState {
  if (audit.status === "Cancelled") return "cancelled";
  if (audit.status === "Completed") return "held";
  if (audit.status === "In Progress") return "progress";
  if (audit.status === "Overdue") {
    const date = audit.audit_date ? new Date(audit.audit_date) : null;
    const passed = date && !Number.isNaN(date.getTime()) && startOfDay(date) <= startOfDay(today);
    return passed && audit.findingsTotal > 0 ? "flag" : "over";
  }
  return "plan";
}

/** The audits that belong to a programme year: scheduled in that year, or with no month yet but numbered for it (INT-26-013 is 2026). */
export function auditsForYear(audits: PlanAudit[], year: number): PlanAudit[] {
  const yy = String(year).slice(-2);
  return audits.filter((audit) => {
    if (audit.audit_month) return audit.audit_month.startsWith(`${year}-`);
    return new RegExp(`-${yy}-`).test(audit.audit_number);
  });
}

/** Audits numbered for this year (INT-26-014) that now sit in next year's programme: carried over, not lost. */
export function carriedToNextYear(audits: PlanAudit[], year: number): PlanAudit[] {
  const yy = String(year).slice(-2);
  return audits.filter(
    (audit) => audit.status !== "Cancelled" && audit.audit_month.startsWith(`${year + 1}-`) && new RegExp(`-${yy}-`).test(audit.audit_number)
  );
}

export type PlanDecision =
  | { kind: "mark-complete"; audit: PlanAudit; text: string }
  | { kind: "reschedule"; audit: PlanAudit; text: string }
  | { kind: "no-month"; audit: PlanAudit; text: string }
  | { kind: "this-month"; audits: PlanAudit[]; text: string };

export type PlanSummary = {
  total: number;
  held: number;
  flagged: number;
  overdue: number;
  inProgress: number;
  toDoThisMonth: number;
  noMonth: number;
  cancelled: number;
  carried: number;
  story: string;
  decisions: PlanDecision[];
  byLead: Array<{ name: string; held: number; total: number }>;
  byType: Array<{ name: string; held: number; total: number }>;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function summarisePlan(all: PlanAudit[], year: number, today: Date = new Date()): PlanSummary {
  const audits = auditsForYear(all, year).filter((audit) => planState(audit, today) !== "cancelled");
  const cancelled = auditsForYear(all, year).length - audits.length;
  const state = (audit: PlanAudit) => planState(audit, today);
  const flagged = audits.filter((a) => state(a) === "flag");
  const overdue = audits.filter((a) => state(a) === "over");
  const inProgress = audits.filter((a) => state(a) === "progress");
  const held = audits.filter((a) => state(a) === "held").length + flagged.length;
  const noMonth = audits.filter((a) => !a.audit_month);
  const thisMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const thisMonthToDo = today.getFullYear() === year ? audits.filter((a) => a.audit_month === thisMonthKey && state(a) === "plan") : [];

  const decisions: PlanDecision[] = [
    ...flagged.map((audit) => ({
      kind: "mark-complete" as const,
      audit,
      text: `Held ${audit.audit_date} with ${audit.findingsTotal} ${plural(audit.findingsTotal, "finding", "findings")} recorded, but still marked Overdue.`,
    })),
    ...overdue.map((audit) => ({
      kind: "reschedule" as const,
      audit,
      text: audit.audit_month ? "Planned for an earlier month and not held. Reschedule it or cancel it." : "Overdue and not held.",
    })),
    ...(thisMonthToDo.length
      ? [{ kind: "this-month" as const, audits: thisMonthToDo, text: `${thisMonthToDo.length} ${plural(thisMonthToDo.length, "audit is", "audits are")} planned for this month and not yet held. Realistic?` }]
      : []),
    ...noMonth.map((audit) => ({
      kind: "no-month" as const,
      audit,
      text: `No month set. Lead: ${audit.lead_auditor && audit.lead_auditor !== "-" ? audit.lead_auditor : "not named"}.`,
    })),
  ];

  const group = (key: (a: PlanAudit) => string) => {
    const map = new Map<string, { held: number; total: number }>();
    for (const audit of audits) {
      const name = key(audit) || "Not named";
      const entry = map.get(name) || { held: 0, total: 0 };
      entry.total += 1;
      if (["held", "flag"].includes(state(audit))) entry.held += 1;
      map.set(name, entry);
    }
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  };

  const parts: string[] = [
    `${held} of ${audits.length} audits in the ${year} programme have been held.`,
    overdue.length ? `${overdue.length} ${plural(overdue.length, "is", "are")} overdue.` : "None are overdue.",
  ];
  if (flagged.length) parts.push(`${flagged.length} ${plural(flagged.length, "was", "were")} held but ${plural(flagged.length, "is", "are")} still marked overdue.`);
  if (thisMonthToDo.length) parts.push(`${thisMonthToDo.length} ${plural(thisMonthToDo.length, "is", "are")} still to do this month.`);
  if (noMonth.length) parts.push(`${noMonth.length} ${plural(noMonth.length, "has", "have")} no month yet.`);

  return {
    total: audits.length,
    held,
    flagged: flagged.length,
    overdue: overdue.length,
    inProgress: inProgress.length,
    toDoThisMonth: thisMonthToDo.length,
    noMonth: noMonth.length,
    cancelled,
    carried: carriedToNextYear(all, year).length,
    story: parts.join(" "),
    decisions,
    byLead: group((a) => (a.lead_auditor && a.lead_auditor !== "-" ? a.lead_auditor : "")),
    byType: group((a) => a.audit_type),
  };
}
