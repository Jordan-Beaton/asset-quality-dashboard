import { auditInYear, formatAuditNumber, parseAuditNumber, planRenumber, programmeYears, scheduledYear, type NumberingAudit } from "../../src/lib/auditNumbering";
import { check, ok, section } from "./harness";

const make = (o: Partial<NumberingAudit>): NumberingAudit => ({ id: o.audit_number || "x", audit_number: "INT-26-001", audit_date: null, audit_month: "2026-03", status: "Planned", ...o });

section("Audit numbering: reading numbers and years");
check("parse", parseAuditNumber("INT-26-002"), { prefix: "INT", yy: "26", seq: 2 });
check("not a number", parseAuditNumber("Base"), null);
check("format", formatAuditNumber("SUP", "27", 7), "SUP-27-007");
check("year from month, else date", [scheduledYear({ audit_month: "2027-03", audit_date: null }), scheduledYear({ audit_month: "", audit_date: "2025-11-26" }), scheduledYear({ audit_month: "", audit_date: null })], [2027, 2025, null]);
ok("in year by month", auditInYear(make({ audit_month: "2027-03" }), 2027) && !auditInYear(make({ audit_month: "2027-03" }), 2026));
ok("unscheduled falls back to the number", auditInYear(make({ audit_month: "", audit_number: "INT-26-013" }), 2026));
check("programme years include this year, next year and any with audits", programmeYears([make({ audit_month: "2025-11" }), make({ audit_month: "2026-02" })], 2026), [2027, 2026, 2025]);

section("Audit numbering: moving to another year");
const programme = [
  make({ id: "base", audit_number: "INT-26-002", audit_month: "2027-03" }),
  make({ id: "dr", audit_number: "INT-26-013", audit_month: "2027-04" }),
  make({ id: "rm", audit_number: "INT-26-014", audit_month: "2027-05" }),
  make({ id: "held", audit_number: "INT-26-001", audit_month: "2026-02", status: "Completed" }),
  make({ id: "sup", audit_number: "SUP-26-005", audit_month: "2027-01" }),
];
const plan = planRenumber(programme);
check("the first in date order takes 001, per prefix", plan.moves.map((m) => `${m.from}>${m.to}`), ["INT-26-002>INT-27-001", "INT-26-013>INT-27-002", "INT-26-014>INT-27-003", "SUP-26-005>SUP-27-001"]);
check("a held audit in its own year is left alone", plan.moves.some((m) => m.id === "held"), false);

const withFindings = planRenumber(programme, { base: { findings: 2, actions: 0, files: 0, linked: 0 } });
check("an audit with findings keeps its number and says why", withFindings.blocked, [{ id: "base", number: "INT-26-002", reason: "it has 2 findings" }]);
check("the others still renumber, from 001", withFindings.moves.slice(0, 2).map((m) => m.to), ["INT-27-001", "INT-27-002"]);

const held = planRenumber([make({ id: "h", audit_number: "INT-26-003", audit_month: "2027-02", status: "Completed" })]);
check("a held audit moved to another year keeps its number", [held.moves.length, held.blocked[0].reason], [0, "it has been held or is under way"]);

const linked = planRenumber([make({ id: "l", audit_number: "INT-26-004", audit_month: "2027-02" })], { l: { findings: 0, actions: 1, files: 1, linked: 1 } });
check("every kind of link is named", linked.blocked[0].reason, "it has 1 linked action, linked NCRs or actions, 1 document");

const free = planRenumber([
  make({ id: "existing", audit_number: "INT-27-001", audit_month: "2027-02" }),
  make({ id: "moved", audit_number: "INT-26-005", audit_month: "2027-06" }),
]);
check("an existing 2027 number is not reused", free.moves.map((m) => m.to), ["INT-27-002"]);

const back = planRenumber([make({ id: "b", audit_number: "INT-27-001", audit_month: "2026-09" }), make({ id: "c", audit_number: "INT-26-001", audit_month: "2026-03" })]);
check("moving back takes the next free number for that year", back.moves.map((m) => m.to), ["INT-26-002"]);

const cancelled = planRenumber([make({ id: "x", audit_number: "INT-26-009", audit_month: "2027-02", status: "Cancelled" })]);
check("cancelled audits are not renumbered or reported", [cancelled.moves.length, cancelled.blocked.length], [0, 0]);
