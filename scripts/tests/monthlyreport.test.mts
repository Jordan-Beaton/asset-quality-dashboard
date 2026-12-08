import { buildQualityOverview } from "../../src/lib/qualityOverview";
import { figuresFromOverview, compareFigures, suggestedSummary, periodKey, previousPeriod, shouldRecordSnapshot, groupReportVersions, type ReportFigures } from "../../src/lib/monthlyReportFigures";
import { check, ok, section } from "./harness";

const now = new Date(2026, 11, 8);
const overview = buildQualityOverview({
  ncrs: [
    { id: "n1", ncr_number: "NCR-1", title: "a", status: "Open", owner: "A", due_date: "2026-10-01", created_at: "2026-03-01" },
    { id: "n2", ncr_number: "NCR-2", title: "b", status: "Open", owner: "A", due_date: "2027-01-01", created_at: "2026-04-01" },
    { id: "n3", ncr_number: "NCR-3", title: "c", status: "Closed", owner: "A", due_date: "2026-05-01", created_at: "2026-02-01" },
  ],
  actions: [{ id: "a1", action_number: "ACT-1", title: "x", department: "Quality", owner: "A", status: "Open", due_date: "2026-06-01", created_at: "2026-01-01" }],
  findings: [],
  audits: [],
  documents: [{ department_owner: "HSEQ", status: "Approved", review_approval_status: null, next_review_date: "2026-01-01" }],
  mocs: [{ change_type: "Temporary", status: "Open", temporary_valid_to: "2026-11-01", created_at: "2026-02-01" }],
  year: 2026,
  now,
});
const fig = figuresFromOverview(overview);

section("Monthly report: figures come from the Overview");
check("open NCRs", fig.openNcrs, 2);
check("NCR overdue share is the Overview's", fig.ncrOverduePct, 50);
check("NCR closure rate", fig.ncrClosurePct, 33);
check("open Quality actions and overdue", [fig.openActions, fig.actionsOverdue], [1, 1]);
check("HSEQ documents overdue", fig.hseqDocsOverdue, 1);
check("MOC open and expired", [fig.openMocs, fig.expiredMocs], [1, 1]);
check("score matches the Overview", fig.score, overview.score);

section("Monthly report: comparison with last month");
const last: ReportFigures = { ...fig, openNcrs: 4, ncrOverduePct: 60, ncrClosurePct: 30, openActions: 0, expiredMocs: 0, openMocs: 3 };
const rows = Object.fromEntries(compareFigures(fig, last, overview).map((r) => [r.key, r]));
check("fewer open NCRs is better", [rows.openNcrs.change, rows.openNcrs.trend], ["-2", "better"]);
check("overdue share down in points", [rows.ncrOverduePct.change, rows.ncrOverduePct.last, rows.ncrOverduePct.trend], ["-10 pts", "60%", "better"]);
check("closure rate up is better", [rows.ncrClosurePct.change, rows.ncrClosurePct.trend], ["+3 pts", "better"]);
check("more open actions is worse", [rows.openActions.change, rows.openActions.trend], ["+1", "worse"]);
check("no change is same", rows.hseqDocsOverdue.trend, "same");
check("expired MOCs rising is worse", rows.expiredMocs.trend, "worse");
check("open MOCs has no good direction", rows.openMocs.trend, "none");
const first = Object.fromEntries(compareFigures(fig, null, overview).map((r) => [r.key, r]));
check("no previous month gives dashes", [first.openNcrs.last, first.openNcrs.change, first.openNcrs.trend], ["-", "-", "none"]);
ok("targets are shown where one exists", rows.ncrOverduePct.target.startsWith("Target 40%") && rows.openNcrs.target === "-");
ok("target state follows the Overview", rows.ncrOverduePct.targetState === "miss");

section("Monthly report: summary, periods, snapshots, versions");
ok("summary names the score and the target", suggestedSummary("December 2026", fig, last, 65).includes("out of 100 in December 2026"));
ok("summary mentions an expired MOC", suggestedSummary("December 2026", fig, null, 65).includes("1 temporary MOC has expired"));
check("period key", periodKey(11, 2026), "2026-12");
check("previous period crosses the year", [previousPeriod("2027-01"), previousPeriod("2026-12")], ["2026-12", "2026-11"]);
check("current month always records", shouldRecordSnapshot("2026-12", now, true), true);
check("last month records only if missing", [shouldRecordSnapshot("2026-11", now, false), shouldRecordSnapshot("2026-11", now, true)], [true, false]);
check("older months never record", shouldRecordSnapshot("2026-04", now, false), false);
const groups = groupReportVersions([
  { id: "1", month_label: "April 2026", created_at: "2026-04-28T09:00:00Z" },
  { id: "2", month_label: "April 2026", created_at: "2026-05-18T09:00:00Z" },
  { id: "3", month_label: "March 2026", created_at: "2026-04-28T10:00:00Z" },
]);
check("one row per month, newest month first", groups.map((g) => g.monthLabel), ["April 2026", "March 2026"]);
check("April has two versions, newest is v2", [groups[0].versions.length, groups[0].latest.version, groups[0].latest.id], [2, 2, "2"]);
