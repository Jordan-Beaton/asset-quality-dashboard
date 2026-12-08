import { planState, auditsForYear, carriedToNextYear, summarisePlan, type PlanAudit } from "../../src/lib/auditPlan";
import { check, ok, section } from "./harness";

const today = new Date("2026-12-08T09:00:00Z");
const make = (o: Partial<PlanAudit>): PlanAudit => ({
  id: o.audit_number || "x",
  audit_number: "INT-26-001",
  title: "T",
  audit_type: "Internal",
  lead_auditor: "Jordan Beaton",
  audit_date: "",
  audit_month: "2026-03",
  status: "Planned",
  findingsTotal: 0,
  ...o,
});

section("Audit plan: what state is each audit in");
check("completed is held", planState(make({ status: "Completed" }), today), "held");
check("cancelled is cancelled", planState(make({ status: "Cancelled" }), today), "cancelled");
check("in progress", planState(make({ status: "In Progress" }), today), "progress");
check("planned is plan", planState(make({}), today), "plan");
check("overdue with no date is overdue", planState(make({ status: "Overdue" }), today), "over");
check("overdue, date passed, findings recorded is flagged as held", planState(make({ status: "Overdue", audit_date: "2026-11-05", findingsTotal: 14 }), today), "flag");
check("overdue, date passed, no findings stays overdue", planState(make({ status: "Overdue", audit_date: "2026-11-05", findingsTotal: 0 }), today), "over");
check("overdue with a future date stays overdue", planState(make({ status: "Overdue", audit_date: "2026-12-20", findingsTotal: 3 }), today), "over");

section("Audit plan: which audits belong to the year");
const list = [
  make({ audit_number: "INT-26-001", audit_month: "2026-03" }),
  make({ audit_number: "INT-26-013", audit_month: "" }),
  make({ audit_number: "SUP-27-001", audit_month: "2027-01" }),
  make({ audit_number: "EXT-25-001", audit_month: "2025-11" }),
  make({ audit_number: "INT-27-002", audit_month: "" }),
];
check("2026 holds the scheduled one and the unscheduled 26 one", auditsForYear(list, 2026).map((a) => a.audit_number), ["INT-26-001", "INT-26-013"]);

section("Audit plan: summary and decisions");
const programme = [
  make({ audit_number: "A1", status: "Completed", audit_month: "2026-02", audit_date: "2026-02-10", findingsTotal: 3 }),
  make({ audit_number: "A2", status: "Completed", audit_month: "2026-04", lead_auditor: "Louise Harvey", audit_date: "2026-04-10" }),
  make({ audit_number: "A3", status: "Overdue", audit_month: "2026-11", audit_date: "2026-11-05", findingsTotal: 14, audit_type: "External", lead_auditor: "Eric Tran" }),
  make({ audit_number: "A4", status: "Overdue", audit_month: "2026-11" }),
  make({ audit_number: "A5", status: "Planned", audit_month: "2026-12" }),
  make({ audit_number: "INT-26-013", status: "Planned", audit_month: "", lead_auditor: "-" }),
  make({ audit_number: "A6", status: "Cancelled", audit_month: "2026-06" }),
];
const s = summarisePlan(programme, 2026, today);
check("cancelled audits are left out of the total", s.total, 6);
check("cancelled count kept", s.cancelled, 1);
check("held includes the one that was held but still overdue", s.held, 3);
check("one is properly overdue", s.overdue, 1);
check("one flagged", s.flagged, 1);
check("one still to do this month", s.toDoThisMonth, 1);
check("one has no month", s.noMonth, 1);
check("decisions: mark complete, reschedule, this month, no month", s.decisions.map((d) => d.kind), ["mark-complete", "reschedule", "this-month", "no-month"]);
ok("the story reads in plain English", s.story.startsWith("3 of 6 audits in the 2026 programme have been held.") && s.story.includes("1 is overdue."));
check("lead split counts the unnamed", s.byLead.find((l) => l.name === "Not named")?.total, 1);
check("type split", s.byType.find((t) => t.name === "External")?.total, 1);
const quiet = summarisePlan([make({ status: "Completed", audit_month: "2026-02" })], 2026, today);
check("nothing to decide when all is held", quiet.decisions.length, 0);
ok("none overdue wording", quiet.story.includes("None are overdue."));

section("Audit plan: carried to next year");
const carried = [
  make({ audit_number: "INT-26-014", audit_month: "2027-02" }),
  make({ audit_number: "SUP-27-001", audit_month: "2027-01" }),
  make({ audit_number: "INT-26-015", audit_month: "2027-03", status: "Cancelled" }),
  make({ audit_number: "INT-26-016", audit_month: "2026-05" }),
];
check("only 2026-numbered audits now in 2027 count as carried, and cancelled ones do not", carriedToNextYear(carried, 2026).map((a) => a.audit_number), ["INT-26-014"]);
check("the summary counts carried audits", summarisePlan(carried, 2026, today).carried, 1);
check("a carried audit leaves this year's total", summarisePlan(carried, 2026, today).total, 1);
