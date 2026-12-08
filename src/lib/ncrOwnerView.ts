// Open NCRs grouped by owner, for the "By owner" view of the NCR register: pure functions (no database, no screen) so they can be tested.
import { daysPastDue, nextChaseAllowed } from "./ncrChase";

export type OwnerNcr = {
  id: string;
  number: string;
  title: string;
  severity: string;
  owner: string;
  status: string;
  due_date: string;
};

export type NcrOwnerGroup = {
  owner: string;
  /** False for a blank owner or a team name: reminders cannot reach one person. */
  named: boolean;
  ncrs: OwnerNcr[];
  late: OwnerNcr[];
  worstDays: number;
  high: number;
  /** Overdue NCRs that can be chased now: named owner, and not chased in the last 7 days. */
  chasable: OwnerNcr[];
};

export const isOwnerNeeded = (owner: string) => !owner.trim() || /\bteam\b/i.test(owner);

export function groupNcrsByOwner(rows: OwnerNcr[], lastChaseById: Record<string, string> = {}, now: Date = new Date()): NcrOwnerGroup[] {
  const open = rows.filter((row) => (row.status || "").trim().toLowerCase() !== "closed");
  const byOwner = new Map<string, OwnerNcr[]>();
  for (const row of open) {
    const key = row.owner.trim() || "No owner named";
    byOwner.set(key, [...(byOwner.get(key) || []), row]);
  }
  const lateDays = (row: OwnerNcr) => daysPastDue(row.due_date ? row.due_date.slice(0, 10) : null, now) ?? 0;
  return Array.from(byOwner.entries())
    .map(([owner, ncrs]) => {
      const named = !isOwnerNeeded(owner === "No owner named" ? "" : owner);
      const late = ncrs.filter((row) => lateDays(row) > 0);
      return {
        owner,
        named,
        ncrs: [...ncrs].sort((a, b) => lateDays(b) - lateDays(a)),
        late,
        worstDays: Math.max(0, ...late.map(lateDays)),
        high: ncrs.filter((row) => ["high", "major", "critical"].includes((row.severity || "").trim().toLowerCase())).length,
        chasable: named ? late.filter((row) => !nextChaseAllowed(lastChaseById[row.id], now)) : [],
      };
    })
    .sort((a, b) => b.late.length - a.late.length || b.ncrs.length - a.ncrs.length || a.owner.localeCompare(b.owner));
}
