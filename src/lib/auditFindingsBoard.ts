// Open audit findings read as "who is late and who do I talk to": pure functions (no database, no screen) so they can be tested.
import { daysPastDue } from "./ncrChase";

export type BoardFinding = {
  id: string;
  reference: string;
  audit_number: string;
  audit_title: string;
  category: string; // Major, Minor, OFI, OBS
  owner: string;
  due_date: string;
  status: string;
};

export type FindingBand = "late30" | "late" | "soon" | "later" | "nodate";

export const FINDING_BANDS: Array<{ key: FindingBand; label: string }> = [
  { key: "late30", label: "Overdue 30+ days" },
  { key: "late", label: "Overdue under 30 days" },
  { key: "soon", label: "Due in 14 days" },
  { key: "later", label: "Due later" },
  { key: "nodate", label: "No due date" },
];

export function findingBand(finding: Pick<BoardFinding, "due_date">, now: Date = new Date()): FindingBand {
  const days = daysPastDue(finding.due_date || null, now);
  if (days === null) return "nodate";
  if (days > 30) return "late30";
  if (days > 0) return "late";
  if (days >= -14) return "soon";
  return "later";
}

export const isLate = (finding: Pick<BoardFinding, "due_date">, now: Date = new Date()) => {
  const band = findingBand(finding, now);
  return band === "late30" || band === "late";
};

export type OwnerGroup = {
  owner: string;
  findings: BoardFinding[];
  late: BoardFinding[];
  worstDays: number;
  majors: number;
};

export type BoardSummary = {
  total: number;
  late: number;
  lateOwners: number;
  soon: number;
  majors: number;
  bandCounts: Record<FindingBand, number>;
  story: string;
  owners: OwnerGroup[];
  similarNames: Array<[string, string]>;
  sharedReferences: number;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Two owner names that probably belong to one person (same last word, first names that start alike), such as Andrew Miller and Andy Miller. */
export function similarOwnerNames(names: string[]): Array<[string, string]> {
  const unique = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < unique.length; i += 1) {
    for (let j = i + 1; j < unique.length; j += 1) {
      const a = unique[i].toLowerCase().split(/\s+/);
      const b = unique[j].toLowerCase().split(/\s+/);
      if (a.length < 2 || b.length < 2) continue;
      if (a[a.length - 1] !== b[b.length - 1]) continue;
      const fa = a[0];
      const fb = b[0];
      if (fa === fb) continue;
      if (fa.startsWith(fb) || fb.startsWith(fa) || fa.slice(0, 3) === fb.slice(0, 3)) pairs.push([unique[i], unique[j]]);
    }
  }
  return pairs;
}

export function summariseFindings(findings: BoardFinding[], now: Date = new Date()): BoardSummary {
  const open = findings.filter((f) => (f.status || "").toLowerCase() !== "closed");
  const bandCounts: Record<FindingBand, number> = { late30: 0, late: 0, soon: 0, later: 0, nodate: 0 };
  for (const f of open) bandCounts[findingBand(f, now)] += 1;

  const byOwner = new Map<string, BoardFinding[]>();
  for (const f of open) {
    const owner = f.owner.trim() || "No owner named";
    byOwner.set(owner, [...(byOwner.get(owner) || []), f]);
  }
  const owners: OwnerGroup[] = Array.from(byOwner.entries())
    .map(([owner, list]) => {
      const late = list.filter((f) => isLate(f, now));
      return {
        owner,
        findings: [...list].sort((a, b) => (daysPastDue(b.due_date || null, now) ?? -9999) - (daysPastDue(a.due_date || null, now) ?? -9999)),
        late,
        worstDays: Math.max(0, ...late.map((f) => daysPastDue(f.due_date || null, now) ?? 0)),
        majors: list.filter((f) => f.category === "Major").length,
      };
    })
    .sort((a, b) => b.late.length - a.late.length || b.findings.length - a.findings.length || a.owner.localeCompare(b.owner));

  const late = bandCounts.late30 + bandCounts.late;
  const lateOwners = owners.filter((o) => o.late.length > 0).length;
  const majors = open.filter((f) => f.category === "Major").length;
  const majorDue = Array.from(new Set(open.filter((f) => f.category === "Major" && f.due_date).map((f) => f.due_date.slice(0, 10)))).sort();

  const refAudits = new Map<string, Set<string>>();
  for (const f of open) {
    const key = f.reference.trim().toLowerCase();
    if (!key) continue;
    refAudits.set(key, (refAudits.get(key) || new Set()).add(f.audit_number));
  }

  const parts = [`${open.length} ${plural(open.length, "finding is", "findings are")} open.`];
  parts.push(late ? `${late} ${plural(late, "is", "are")} overdue, spread across ${lateOwners} ${plural(lateOwners, "person", "people")}.` : "None are overdue.");
  if (bandCounts.soon) parts.push(`${bandCounts.soon} more ${plural(bandCounts.soon, "falls", "fall")} due in the next 14 days.`);
  if (majors) {
    const when = majorDue.length === 1 ? ` ${plural(majors, "It is", "They are")} due ${new Date(majorDue[0] + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.` : "";
    parts.push(`${majors} ${plural(majors, "is", "are")} Major.${when}`);
  }

  return {
    total: open.length,
    late,
    lateOwners,
    soon: bandCounts.soon,
    majors,
    bandCounts,
    story: parts.join(" "),
    owners,
    similarNames: similarOwnerNames(open.map((f) => f.owner)),
    sharedReferences: Array.from(refAudits.values()).filter((audits) => audits.size > 1).length,
  };
}
