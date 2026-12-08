import { buildQualityOverview, currentTargets, isQualityAction, type QualityOverviewInput } from "../../src/lib/qualityOverview";
import { check, ok, section } from "./harness";

const now = new Date("2026-12-08T10:00:00Z");
const base = (o: Partial<QualityOverviewInput>): QualityOverviewInput => ({ ncrs: [], actions: [], findings: [], audits: [], documents: [], mocs: [], year: 2026, now, ...o });
const ncr = (id: string, status: string, due: string, owner = "Louise Harvey") => ({ id, ncr_number: id, title: "t " + id, status, owner, due_date: due, created_at: "2026-03-01T00:00:00Z" });
const act = (id: string, status: string, due: string, department = "Quality", source = "") => ({ id, action_number: id, title: "a " + id, department, source, owner: "Daniel Fraser", status, due_date: due, created_at: "2026-02-01T00:00:00Z" });

section("Quality overview: what counts as a Quality action");
check("Quality department counts", isQualityAction({ department: "Quality", source: "" }), true);
check("HSEQ from an NCR counts", isQualityAction({ department: "HSEQ", source: "NCR/CAPA" }), true);
check("HSEQ from an audit finding counts", isQualityAction({ department: "HSEQ", source: "Audit Finding" }), true);
check("HSEQ with another source does not", isQualityAction({ department: "HSEQ", source: "Meeting" }), false);
check("another department does not", isQualityAction({ department: "Operations", source: "NCR/CAPA" }), false);

section("Quality overview: overdue and open");
const o1 = buildQualityOverview(
  base({
    ncrs: [ncr("N1", "Open", "2026-09-30"), ncr("N2", "Open", "2026-12-01"), ncr("N3", "Open", "2027-02-01"), ncr("N4", "Closed", "2026-01-01"), ncr("N5", "Open", "2026-10-01", "CMOS Management Team")],
    actions: [act("A1", "Open", "2026-06-15"), act("A2", "Closed", "2026-01-01"), act("A3", "Open", "2027-01-01"), act("A4", "Open", "2026-01-01", "Operations"), act("A5", "Open", "2026-11-01", "HSEQ", "NCR/CAPA")],
  })
);
const k = (key: string) => o1.kpis.find((x) => x.key === key)!;
check("three of four open NCRs are overdue (closed never counts)", k("ncr").value, "3");
ok("the NCR detail gives the open count and share", k("ncr").detail.startsWith("of 4 open (75%)"));
check("Quality actions: open ones only, other departments left out", k("actions").value, "3");
ok("overdue actions are described with the oldest age", k("actions").detail.startsWith("2 overdue, oldest 176 days"));
check("team-owned NCRs are counted", o1.teamOwned, 1);
check("owners are listed biggest first", o1.owners[0].owner, "Louise Harvey");

section("Quality overview: the score");
const allClosed = buildQualityOverview(base({ ncrs: [ncr("N1", "Closed", "2026-01-01")], findings: [], audits: [], mocs: [], actions: [] }));
check("everything closed, nothing open scores 100", allClosed.score, 100);
const half = buildQualityOverview(base({ ncrs: [ncr("N1", "Closed", "2026-01-01"), ncr("N2", "Open", "2027-05-01")] }));
check("half the NCRs closed, no other data: 30% weight on 50 and 20% on 100, shared across 50%", half.score, 70);
check("no data at all is not scored as a failure of everything", buildQualityOverview(base({})).score, 100);

section("Quality overview: the headline names the biggest drag");
ok("late NCRs are named", o1.headline.includes("Late NCRs are the main drag: 3 of 4 open are past due."));
ok("a quiet position says so", buildQualityOverview(base({})).headline.includes("Nothing significant is overdue."));

section("Quality overview: audits match the Audits dashboard");
const audits = [
  { id: "a1", audit_number: "X1", title: "held", status: "Completed", audit_date: "2026-11-01", audit_month: "2026-11" },
  { id: "a2", audit_number: "X2", title: "held but marked overdue", status: "Overdue", audit_date: "2026-11-05", audit_month: "2026-11" },
  { id: "a3", audit_number: "X3", title: "overdue no date", status: "Overdue", audit_date: null, audit_month: "2026-11" },
  { id: "a4", audit_number: "X4", title: "planned in the past", status: "Planned", audit_date: null, audit_month: "2026-10" },
  { id: "a5", audit_number: "X5", title: "this month", status: "Planned", audit_date: null, audit_month: "2026-12" },
  { id: "a6", audit_number: "X6", title: "cancelled", status: "Cancelled", audit_date: null, audit_month: "2026-12" },
];
const o2 = buildQualityOverview(base({ audits, findings: [{ id: "f1", audit_id: "a2", category: "Minor", status: "Open", due_date: "2027-01-01" }] }));
ok("a held audit still marked overdue is not counted overdue, an overdue one with no evidence is", o2.kpis.find((x) => x.key === "audits")!.detail.includes("2 overdue overall"));
check("this month shows one planned, none held, cancelled left out", o2.kpis.find((x) => x.key === "audits")!.value, "0 / 1");

section("Quality overview: documents and MOCs");
const docs = [
  { department_owner: "HSEQ", status: "Live", review_approval_status: "Approved", next_review_date: "2026-11-01" },
  { department_owner: "HSEQ", status: "Live", review_approval_status: "Approved", next_review_date: "2027-11-01" },
  { department_owner: "Finance", status: "Live", review_approval_status: "Approved", next_review_date: "2026-01-01" },
];
const o3 = buildQualityOverview(base({ documents: docs, mocs: [{ change_type: "Temporary", status: "Open", temporary_valid_to: "2026-11-30", created_at: "2026-05-01T00:00:00Z" }] }));
check("only HSEQ documents are counted, the all-department figure is kept", [o3.hseqDocsOverdue, o3.allDepartmentDocsOverdue], [1, 2]);
check("an expired temporary MOC is counted", o3.kpis.find((x) => x.key === "mocs")!.value, "1");

section("Quality overview: ageing and the oldest items");
const o4 = buildQualityOverview(base({ ncrs: [ncr("N1", "Open", "2026-12-01"), ncr("N2", "Open", "2026-10-01"), ncr("N3", "Open", "2026-07-01"), ncr("N4", "Open", "2027-02-01")] }));
check("NCR ageing buckets", o4.ageing[0].buckets, { notDue: 1, d1to30: 1, d31to90: 1, over90: 1 });
check("oldest first, actions and NCRs together", buildQualityOverview(base({ ncrs: [ncr("N1", "Open", "2026-10-01")], actions: [act("A1", "Open", "2026-06-01")] })).stuck.map((s) => s.number), ["A1", "N1"]);
ok("only NCRs and actions are listed, with a link to open each", o4.stuck.every((s) => s.href.startsWith("/ncr-capa?view=register&selected=")));

section("Quality overview: targets step down in stages");
check("before March 2027", currentTargets(new Date("2026-12-08T00:00:00Z")).ncrOverdueMax, 40);
check("from March 2027", currentTargets(new Date("2027-03-02T00:00:00Z")).ncrOverdueMax, 20);
check("from July 2027", currentTargets(new Date("2027-07-02T00:00:00Z")).ncrOverdueMax, 10);
check("an NCR overdue share of 75% misses the 40% target", o1.targets.find((t) => t.key === "ncrOverdue")!.met, false);
