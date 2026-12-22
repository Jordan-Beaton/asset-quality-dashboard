import { buildRunSteps, compareRevisions, guessOwnParty, guessPointKind, readItpTables, tableFromSheet, tablesFromHtml } from "../../src/lib/internalItp";
import { check, ok, section } from "./harness";

// A cut-down Enshore-style Word table: a two-row header with the parties side by side, and who/how often in one cell.
const html = `<h1>ENGINEERING READINESS</h1><table>
<tr><td rowspan="2"><p>Task No.</p></td><td rowspan="2"><p>Activity Description</p></td><td rowspan="2"><p>Who</p></td><td rowspan="2"><p>Controlling Document</p></td><td rowspan="2"><p>Acceptance Criteria</p></td><td rowspan="2"><p>Verifying Deliverable</p></td><td colspan="3"><p>Surveillance</p></td></tr>
<tr><td><p>ENS</p></td><td><p>NEX</p></td><td><p>CIDAC</p></td></tr>
<tr><td><p>6.1</p></td><td><p>Approve trial basis</p></td><td><p>PM / ENG</p><p>Each package</p></td><td><p>Trials SOW</p></td><td><p>Validated &amp; issued</p></td><td><p>Procedure Record: </p></td><td><p>H</p></td><td><p>I</p></td><td><p>-</p></td></tr>
<tr><td><p>6.2</p></td><td><p>Verify limits</p></td><td><p>ENG</p><p>Each configuration</p></td><td><p>SOW 4.2</p></td><td><p>Within limits</p></td><td><p>Handling analysis</p></td><td><p>R</p></td><td><p>W</p></td><td><p>-</p></td></tr>
</table>`;

section("Internal ITP: reading a Word layout");
const word = readItpTables(tablesFromHtml(html));
check("both activities are read", word.steps.map((s) => s.number), ["6.1", "6.2"]);
check("the three parties are found from the second header row", word.parties, ["ENS", "NEX", "CIDAC"]);
check("the heading before the table is the stage", word.steps[0].stage, "ENGINEERING READINESS");
check("who and how often are separated", [word.steps[0].role, word.steps[0].timing], ["PM / ENG", "Each package"]);
check("an empty Record label is dropped", word.steps[0].record, "Procedure");
check("entities are decoded", word.steps[0].acceptance, "Validated & issued");
check("codes are kept by party", word.steps[1].codes, { ENS: "R", NEX: "W", CIDAC: "-" });
check("Enshore's column is recognised", guessOwnParty(word.parties), "ENS");

// A cut-down client spreadsheet: group headings, merged cells, stage rows and a numbered activity table.
const sheet = tableFromSheet(
  "ITP",
  [
    ["Activity", "", "", "", "Inspection / Test Control Points of Party", ""],
    ["No.", "(Sub-) Activity / Process Description", "Timing and Frequency", "Verifying Record", "Contractor", "Subcontractor (ENS)"],
    ["1", "Pre-Execution Readiness", "", "", "", ""],
    ["1.1", "Cable lay engineering", "Prior to mobilisation", "Approved procedure", "HP", "RP"],
    ["1.2", "Lay spread installation", "First cable; re-confirm for cables 2 and 3", "Checklist", "WP", "HP"],
    ["2", "Mobilisation", "", "", "", ""],
    ["2.1", "Calibration", "Mobilisation", "Certificates", "N/A", "WP"],
  ],
  [{ s: { r: 0, c: 4 }, e: { r: 0, c: 5 } }],
);
section("Internal ITP: reading a spreadsheet layout");
const excel = readItpTables([sheet]);
check("activities are read and stage rows are not", excel.steps.map((s) => s.number), ["1.1", "1.2", "2.1"]);
check("stages come from the stage rows", excel.steps.map((s) => s.stage), ["1. Pre-Execution Readiness", "1. Pre-Execution Readiness", "2. Mobilisation"]);
check("party columns are those filled with codes", excel.parties, ["Contractor", "Subcontractor (ENS)"]);
check("timing and record are matched by heading", [excel.steps[0].timing, excel.steps[0].record], ["Prior to mobilisation", "Approved procedure"]);
check("a sheet without numbered activities is ignored", readItpTables([tableFromSheet("Notes", [["Instructions"], ["1.", "Complete header"]])]).steps.length, 0);

section("Internal ITP: point types and runs");
check("codes map to point types", ["HP", "H", "WP", "RP", "A", "MP", "N", "I", "N/A", "-", "RP/HP"].map(guessPointKind), ["hold", "hold", "witness", "review", "review", "monitor", "notify", "none", "none", "none", "hold"]);
const first = buildRunSteps({ steps: excel.steps, ownParty: "Subcontractor (ENS)", kinds: {}, assignees: {}, runIndex: 0 });
const second = buildRunSteps({ steps: excel.steps, ownParty: "Subcontractor (ENS)", kinds: { WP: "hold" }, assignees: { "": "Jordan Beaton" }, runIndex: 1 });
check("point types follow Enshore's column", first.map((s) => s.point_kind), ["review", "hold", "witness"]);
check("a confirmed code meaning overrides the guess", second.map((s) => s.point_kind), ["review", "hold", "hold"]);
check("nothing is a re-confirm on the first run", first.some((s) => s.reconfirm), false);
check("later runs re-confirm only the steps the plan says", second.map((s) => s.reconfirm), [false, true, false]);
ok("assignees are applied by role", second.every((s) => s.assigned_to === "Jordan Beaton"));

section("Internal ITP: revisions");
const was = [{ number: "1.1", activity: "Lay plan", acceptance: "Approved", code: "HP" }, { number: "1.2", activity: "Calibrate", acceptance: "In date", code: "RP" }, { number: "1.3", activity: "Trial", acceptance: "Passed", code: "WP" }];
const now = [{ number: "1.1", activity: " lay  plan ", acceptance: "Approved", code: "HP" }, { number: "1.2", activity: "Calibrate", acceptance: "In date", code: "HP" }, { number: "1.4", activity: "New check", acceptance: "OK", code: "WP" }];
check("added, removed and changed steps are told apart, ignoring spacing and case", compareRevisions(was, now), { added: ["1.4"], removed: ["1.3"], changed: ["1.2"], unchanged: 1 });
