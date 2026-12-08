// The headline figures of the Monthly Management Report: taken from the Quality Overview so the two always agree,
// compared with the figures saved for the month before. Pure functions (no database, no screen) so they can be tested.

import type { QualityOverview } from "./qualityOverview";

export type ReportFigures = {
  score: number;
  openNcrs: number;
  ncrOverduePct: number;
  ncrClosurePct: number;
  openActions: number;
  actionsOverdue: number;
  openFindings: number;
  findingsOverdue: number;
  hseqDocsOverdue: number;
  openMocs: number;
  expiredMocs: number;
};

const pressureOf = (o: QualityOverview, key: string) => o.pressure.find((p) => p.key === key);
const targetOf = (o: QualityOverview, key: string) => o.targets.find((t) => t.key === key);

export function figuresFromOverview(o: QualityOverview): ReportFigures {
  return {
    score: o.score,
    openNcrs: o.openNcrs,
    ncrOverduePct: targetOf(o, "ncrOverdue")?.value ?? 0,
    ncrClosurePct: targetOf(o, "ncrClosure")?.value ?? 0,
    openActions: o.openActions,
    actionsOverdue: pressureOf(o, "actions")?.overdue ?? 0,
    openFindings: o.openFindings,
    findingsOverdue: pressureOf(o, "findings")?.overdue ?? 0,
    hseqDocsOverdue: o.hseqDocsOverdue,
    openMocs: o.openMocs,
    expiredMocs: o.expiredTempMocs,
  };
}

type Rule = { key: keyof ReportFigures; label: string; good: "lower" | "higher" | "none"; unit: "count" | "pts"; targetKey?: string };

const RULES: Rule[] = [
  { key: "openNcrs", label: "Open NCRs", good: "lower", unit: "count" },
  { key: "ncrOverduePct", label: "NCRs overdue (share of open)", good: "lower", unit: "pts", targetKey: "ncrOverdue" },
  { key: "ncrClosurePct", label: "NCR closure rate", good: "higher", unit: "pts", targetKey: "ncrClosure" },
  { key: "openActions", label: "Open Quality actions", good: "lower", unit: "count" },
  { key: "actionsOverdue", label: "Quality actions overdue", good: "lower", unit: "count", targetKey: "actionsOverdue" },
  { key: "openFindings", label: "Open audit findings", good: "lower", unit: "count" },
  { key: "findingsOverdue", label: "Audit findings overdue", good: "lower", unit: "count" },
  { key: "hseqDocsOverdue", label: "HSEQ documents overdue", good: "lower", unit: "count", targetKey: "docs" },
  { key: "expiredMocs", label: "Temporary MOCs expired", good: "lower", unit: "count" },
  { key: "openMocs", label: "MOCs open", good: "none", unit: "count" },
];

export type FigureRow = {
  key: keyof ReportFigures;
  label: string;
  value: string;
  last: string;
  change: string;
  /** better / worse than last month, "same", or "none" when there is nothing to compare or no view on which way is good. */
  trend: "better" | "worse" | "same" | "none";
  target: string;
  targetState: "hit" | "miss" | "none";
};

const pctText = (n: number) => `${n}%`;

export function compareFigures(current: ReportFigures, previous: ReportFigures | null, overview: Pick<QualityOverview, "targets">): FigureRow[] {
  return RULES.map((rule) => {
    const now = current[rule.key];
    const before = previous ? previous[rule.key] : null;
    const fmt = (n: number) => (rule.unit === "pts" ? pctText(n) : String(n));
    let change = "-";
    let trend: FigureRow["trend"] = "none";
    if (before !== null && before !== undefined) {
      const diff = now - before;
      const unit = rule.unit === "pts" ? " pts" : "";
      change = diff === 0 ? "0" : `${diff > 0 ? "+" : "-"}${Math.abs(diff)}${unit}`;
      if (diff === 0) trend = "same";
      else if (rule.good === "none") trend = "none";
      else trend = (diff < 0) === (rule.good === "lower") ? "better" : "worse";
    }
    const t = rule.targetKey ? overview.targets.find((x) => x.key === rule.targetKey) : undefined;
    const target = t ? `Target ${t.target}%${t.direction === "atMost" ? " or less" : t.key === "docs" ? " in date" : " or more"}` : "-";
    return {
      key: rule.key,
      label: rule.label,
      value: fmt(now),
      last: before === null || before === undefined ? "-" : fmt(before),
      change,
      trend,
      target,
      targetState: t ? (t.met ? "hit" : "miss") : "none",
    };
  });
}

/** A short, plain paragraph a person can keep or rewrite. Not AI: it only says what the figures say. */
export function suggestedSummary(monthLabel: string, current: ReportFigures, previous: ReportFigures | null, scoreTarget: number): string {
  const parts: string[] = [];
  const scoreWord = current.score >= scoreTarget ? "on track against" : `${scoreTarget - current.score} below`;
  parts.push(`Quality control scored ${current.score} out of 100 in ${monthLabel}, ${current.score >= scoreTarget ? `${scoreWord} the target of ${scoreTarget}` : `${scoreWord} the current target of ${scoreTarget}`}.`);
  if (previous) {
    const moved = current.score - previous.score;
    if (moved !== 0) parts.push(`The score ${moved > 0 ? "rose" : "fell"} by ${Math.abs(moved)} on last month.`);
    const diff = current.ncrOverduePct - previous.ncrOverduePct;
    if (diff !== 0) parts.push(`The share of open NCRs that are overdue ${diff < 0 ? "dropped" : "rose"} ${Math.abs(diff)} points to ${current.ncrOverduePct}%.`);
  }
  if (current.expiredMocs > 0) parts.push(`${current.expiredMocs} temporary MOC${current.expiredMocs === 1 ? " has" : "s have"} expired and need${current.expiredMocs === 1 ? "s" : ""} a decision.`);
  if (current.actionsOverdue > 0) parts.push(`${current.actionsOverdue} Quality action${current.actionsOverdue === 1 ? " is" : "s are"} overdue.`);
  return parts.join(" ");
}

/** The period key for a month index (0-11) and year: "2026-12". */
export function periodKey(monthIndex: number, year: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

export function previousPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? periodKey(11, y - 1) : periodKey(m - 2, y);
}

/**
 * Whether saving a report should record a snapshot of today's figures for its month.
 * Live figures only describe the current month, or the month just ended (reports are usually written in the first days of the next month).
 */
export function shouldRecordSnapshot(period: string, now: Date, existing: boolean): boolean {
  const current = periodKey(now.getMonth(), now.getFullYear());
  if (period === current) return true;
  return period === previousPeriod(current) && !existing;
}

/** Saved reports gathered by month: newest version first, with a version number counted from the oldest (v1). */
export function groupReportVersions<T extends { id: string; month_label: string; created_at: string | null }>(reports: T[]): Array<{ monthLabel: string; latest: T & { version: number }; versions: Array<T & { version: number }> }> {
  const byMonth = new Map<string, T[]>();
  for (const r of reports) byMonth.set(r.month_label, [...(byMonth.get(r.month_label) || []), r]);
  const groups = [...byMonth.entries()].map(([monthLabel, list]) => {
    const oldestFirst = [...list].sort((a, b) => (a.created_at || "").localeCompare(b.created_at || ""));
    const versions = oldestFirst.map((r, i) => ({ ...r, version: i + 1 })).reverse();
    return { monthLabel, latest: versions[0], versions };
  });
  return groups.sort((a, b) => (b.latest.created_at || "").localeCompare(a.latest.created_at || ""));
}
