import { buildPointRows } from "../../src/lib/itpPointsExport";
import { check, section } from "./harness";

section("Excel extract of inspection points");
const itps = [
  { id: "i1", document_number: "ITP-010", title: "Steel", supplier: "Stalkon", scope: "Trencher", project_itp_revisions: [{ id: "r-old", revision: "A", is_current: false, uploaded_at: "2026-01-01" }, { id: "r-now", revision: "B", is_current: true, uploaded_at: "2026-06-01" }] },
  { id: "i2", document_number: "ITP-002", title: "Pods", supplier: "SMD", scope: null, project_itp_revisions: [{ id: "r2", revision: "A", is_current: false, uploaded_at: "2026-02-01" }, { id: "r3", revision: "B", is_current: false, uploaded_at: "2026-03-01" }] },
];
const noi = [
  { itp_id: "i1", revision_id: "r-now", section_number: "3.10", activity_description: "Load test", intervention_type: "H", status: "Planned", planned_date: "2026-12-03", noi_number: "047", notes: "" },
  { itp_id: "i1", revision_id: "r-now", section_number: "3.2", activity_description: "Surface check", intervention_type: "W/H", status: "Planned", planned_date: null, noi_number: null, notes: "n" },
  { itp_id: "i1", revision_id: "r-old", section_number: "9.9", activity_description: "From an old revision", intervention_type: "W", status: "Planned", planned_date: null, noi_number: null, notes: "" },
  { itp_id: "i2", revision_id: "r3", section_number: "1.1", activity_description: "Pod check", intervention_type: "W", status: "Planned", planned_date: null, noi_number: null, notes: "" },
];
const review = [
  { itp_id: "i1", revision_id: "r-now", section_number: "3.2", activity_description: "Surface check", code: "R", status: "Accepted", reviewer: "A Person", target_date: "2026-12-01", decided_by: "B Person", decided_at: "2026-12-02T10:00:00Z", decision_note: "ok" },
  { itp_id: "i1", revision_id: "r-old", section_number: "9.9", activity_description: "Old review", code: "A", status: "Pending", reviewer: null, target_date: null, decided_by: null, decided_at: null, decision_note: null },
];
const rows = buildPointRows(itps, noi, review);
check("only the current revision of each ITP is used", rows.map((r) => r.activity), ["Pod check", "Surface check", "Surface check", "Load test"]);
check("a superseded revision's points are left out", rows.some((r) => /old/i.test(r.activity)), false);
check("sorted by ITP number, then section (3.2 before 3.10), then type", rows.map((r) => `${r.itp.document_number}|${r.section}|${r.code}`), ["ITP-002|1.1|W", "ITP-010|3.2|W/H", "ITP-010|3.2|R", "ITP-010|3.10|H"]);
check("witness, hold and review points all come through", [...new Set(rows.flatMap((r) => r.code.split("/")))].sort(), ["H", "R", "W"]);
check("a review point carries who decided and its status", rows.filter((r) => r.code === "R").map((r) => [r.reviewer, r.decidedBy, r.status]), [["A Person", "B Person", "Accepted"]]);
check("a hold point carries its NOI number", rows.find((r) => r.activity === "Load test")?.noi, "047");
check("an ITP with no current revision uses its newest", rows.find((r) => r.itp.id === "i2")?.revision, "B");
check("no points gives no rows", buildPointRows(itps, [], []).length, 0);
