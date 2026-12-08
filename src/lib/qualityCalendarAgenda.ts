// The Quality Calendar agenda: what is late, what is this week, what is coming. Pure functions (no database, no screen) so they can be tested.

export type AgendaEvent = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  endDate?: string;
  /** "Overdue" marks a missed deadline; Closed / Complete / Completed / Cancelled leave the agenda. */
  status: string;
};

export type AgendaWeek<T> = { start: string; label: string; items: T[] };

export type Agenda<T> = {
  overdue: T[];
  thisWeek: T[];
  nextWeeks: AgendaWeek<T>[];
  counts: { overdue: number; thisWeek: number; next30: number; oldestOverdueDays: number };
};

const DAY = 86400000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseKey(key: string): Date {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((parseKey(toKey).getTime() - parseKey(fromKey).getTime()) / DAY);
}

/** Closed, completed and cancelled items are history, not agenda. */
export function leavesAgenda(status: string | null | undefined): boolean {
  return ["closed", "complete", "completed", "cancelled"].includes((status || "").trim().toLowerCase());
}

/** The Monday on or before a date. */
export function weekStart(key: string): string {
  const d = parseKey(key);
  const offset = (d.getDay() + 6) % 7;
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset));
}

const weekLabel = (start: string) =>
  `Week of ${parseKey(start).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;

/**
 * Overdue    = marked Overdue (open and past its date).
 * This week  = from today to the coming Sunday, plus anything already running (an event whose end date has not passed).
 * Next weeks = after this week up to 30 days from today, grouped by week.
 */
export function buildAgenda<T extends AgendaEvent>(events: T[], today: Date = new Date()): Agenda<T> {
  const todayKey = dateKey(startOfDay(today));
  const sundayKey = dateKey(new Date(parseKey(weekStart(todayKey)).getTime() + 6 * DAY + 3600000));
  const limitKey = dateKey(new Date(parseKey(todayKey).getTime() + 30 * DAY + 3600000));

  const overdue: T[] = [];
  const thisWeek: T[] = [];
  const weeks = new Map<string, T[]>();

  const sorted = [...events].filter((e) => e.date && !leavesAgenda(e.status)).sort((a, b) => a.date.localeCompare(b.date));
  for (const event of sorted) {
    if (event.status === "Overdue") {
      overdue.push(event);
      continue;
    }
    const running = event.date < todayKey && !!event.endDate && event.endDate >= todayKey;
    const effective = running ? todayKey : event.date;
    if (effective < todayKey || effective > limitKey) continue;
    if (effective <= sundayKey) {
      thisWeek.push(event);
      continue;
    }
    const start = weekStart(effective);
    weeks.set(start, [...(weeks.get(start) || []), event]);
  }

  const nextWeeks = [...weeks.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([start, items]) => ({ start, label: weekLabel(start), items }));

  const oldestOverdueDays = overdue.length ? Math.max(...overdue.map((e) => daysBetween(e.date, todayKey))) : 0;
  return {
    overdue,
    thisWeek,
    nextWeeks,
    counts: { overdue: overdue.length, thisWeek: thisWeek.length, next30: nextWeeks.reduce((n, w) => n + w.items.length, 0) + thisWeek.length, oldestOverdueDays },
  };
}

/** "Today", "In 3 days", "176 days late" - the small line under the date. */
export function relativeDays(eventDate: string, today: Date = new Date()): string {
  const diff = daysBetween(dateKey(startOfDay(today)), eventDate);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff > 1) return `In ${diff} days`;
  return `${-diff} day${diff === -1 ? "" : "s"} late`;
}
