import { buildAgenda, relativeDays, weekStart, leavesAgenda } from "../../src/lib/qualityCalendarAgenda";
import { check, ok, section } from "./harness";

// Tuesday 8 December 2026
const today = new Date(2026, 11, 8);
const ev = (id: string, date: string, status = "Scheduled", endDate?: string) => ({ id, date, status, endDate });

const agenda = buildAgenda(
  [
    ev("late1", "2026-06-15", "Overdue"),
    ev("late2", "2026-10-01", "Overdue"),
    ev("today", "2026-12-08"),
    ev("sun", "2026-12-13"),
    ev("mon", "2026-12-14"),
    ev("wed", "2026-12-16"),
    ev("far", "2026-12-24"),
    ev("beyond", "2027-02-01"),
    ev("past-closed", "2026-11-01", "Closed"),
    ev("future-cancelled", "2026-12-10", "Cancelled"),
    ev("running", "2026-12-01", "Scheduled", "2026-12-10"),
    ev("ended", "2026-12-01", "Scheduled", "2026-12-05"),
  ],
  today,
);
const all = JSON.stringify(agenda);

section("Calendar agenda: grouping");
check("overdue are the Overdue ones", agenda.overdue.map((e) => e.id), ["late1", "late2"]);
check("this week runs to Sunday and includes running events", agenda.thisWeek.map((e) => e.id).sort(), ["running", "sun", "today"]);
check("next weeks grouped by Monday", agenda.nextWeeks.map((w) => w.start), ["2026-12-14", "2026-12-21"]);
check("week of 14 Dec holds Mon and Wed", agenda.nextWeeks[0].items.map((e) => e.id), ["mon", "wed"]);
ok("nothing past 30 days", !all.includes("beyond"));
ok("closed and cancelled leave the agenda", !all.includes("past-closed") && !all.includes("future-cancelled"));
ok("an ended multi-day event is dropped", !all.includes('"ended"'));

section("Calendar agenda: counts and wording");
check("oldest overdue is counted in days", agenda.counts.oldestOverdueDays, 176);
check("next 30 days includes this week", agenda.counts.next30, 6);
check("weekStart of a Sunday is the Monday before", weekStart("2026-12-13"), "2026-12-07");
check("relative wording", [relativeDays("2026-12-08", today), relativeDays("2026-12-11", today), relativeDays("2026-12-07", today), relativeDays("2026-06-15", today)], ["Today", "In 3 days", "1 day late", "176 days late"]);
ok("leavesAgenda is case-insensitive", leavesAgenda(" Closed ") && !leavesAgenda("Overdue") && !leavesAgenda(null));
