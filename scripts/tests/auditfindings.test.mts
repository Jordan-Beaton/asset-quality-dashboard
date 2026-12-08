import { findingBand, similarOwnerNames, summariseFindings, type BoardFinding } from "../../src/lib/auditFindingsBoard";
import { buildFindingsChaseEmail } from "../../src/lib/auditChase";
import { check, ok, section } from "./harness";

const now = new Date("2026-12-08T10:00:00Z");
const f = (o: Partial<BoardFinding>): BoardFinding => ({
  id: o.id || Math.random().toString(36).slice(2),
  reference: "F-001",
  audit_number: "INT-26-001",
  audit_title: "Audit",
  category: "Minor",
  owner: "Peter Ridley",
  due_date: "2027-01-31",
  status: "Open",
  ...o,
});

section("Audit findings: how late is each one");
check("more than 30 days late", findingBand({ due_date: "2026-09-30" }, now), "late30");
check("a few days late", findingBand({ due_date: "2026-12-04" }, now), "late");
check("due today counts as due soon", findingBand({ due_date: "2026-12-08" }, now), "soon");
check("due in 14 days is due soon", findingBand({ due_date: "2026-12-22" }, now), "soon");
check("due in 15 days is later", findingBand({ due_date: "2026-12-23" }, now), "later");
check("no due date", findingBand({ due_date: "" }, now), "nodate");

section("Audit findings: names that look like one person");
check("Andrew and Andy Miller", similarOwnerNames(["Andrew Miller", "Andy Miller", "Peter Ridley"]), [["Andrew Miller", "Andy Miller"]]);
check("different people with a shared surname are not matched", similarOwnerNames(["Louise Harvey", "Peter Harvey"]), []);
check("same name twice is not a pair", similarOwnerNames(["Peter Ridley", "Peter Ridley"]), []);

section("Audit findings: the board summary");
const list = [
  f({ owner: "Peter Ridley", due_date: "2026-09-30" }),
  f({ owner: "Peter Ridley", due_date: "2026-10-29", reference: "F-002" }),
  f({ owner: "Amy Anderson", due_date: "2026-12-04", audit_number: "INT-26-016" }),
  f({ owner: "Louise Harvey", due_date: "2027-01-31", category: "Major", reference: "F-01" }),
  f({ owner: "Louise Harvey", due_date: "2027-01-31", category: "Major", reference: "F-01", audit_number: "INT-26-012" }),
  f({ owner: "Les Middleton", due_date: "2026-12-18", category: "OFI" }),
  f({ owner: "Gone Away", due_date: "2026-01-01", status: "Closed" }),
];
const s = summariseFindings(list, now);
check("closed findings are left out", s.total, 6);
check("three are overdue", s.late, 3);
check("across two people", s.lateOwners, 2);
check("one due in 14 days", s.soon, 1);
check("two Majors", s.majors, 2);
check("owner with the most overdue is first", s.owners[0].owner, "Peter Ridley");
check("worst days late for Peter", s.owners[0].worstDays, 69);
ok("the story names the Major due date", s.story.includes("are due 31 January 2027."));
ok("the story starts with the open count", s.story.startsWith("6 findings are open."));
check("F-001 and F-01 each sit on two audits", s.sharedReferences, 2);
check("no owner is grouped", summariseFindings([f({ owner: "" })], now).owners[0].owner, "No owner named");
check("nothing late says so", summariseFindings([f({})], now).story.includes("None are overdue."), true);

section("Audit findings: the Chase email");
const email = buildFindingsChaseEmail({
  ownerName: "Peter Ridley",
  chaserName: "Jordan Beaton",
  findings: [
    { audit_number: "INT-26-010", reference: "F-001", category: "Minor", due_date: "2026-11-18" },
    { audit_number: "EXT-26-002", reference: "F-005", category: "OFI", due_date: "2026-09-30" },
  ],
  itemUrl: "https://example.test/audits?tab=findings&view=open-findings",
  now,
});
check("subject counts the findings", email.subject, "Action needed: 2 audit findings are overdue");
check("one finding is singular", buildFindingsChaseEmail({ ownerName: "A", chaserName: "B", findings: [{ audit_number: "X", reference: "F-1", category: "OFI", due_date: "2026-11-18" }], itemUrl: "https://e.test", now }).subject, "Action needed: 1 audit finding is overdue");
ok("every finding is listed with how late it is", email.html.includes("EXT-26-002") && email.html.includes("69 days late") && email.html.includes("INT-26-010") && email.html.includes("20 days late"));
ok("the worst one is listed first", email.html.indexOf("EXT-26-002") < email.html.indexOf("INT-26-010"));
ok("the link is in the button and as plain text", email.html.split("https://example.test/audits?tab=findings&amp;view=open-findings").length === 4);
ok("never says escalate", !/escalat/i.test(email.html + email.subject));
ok("a hostile reference cannot inject HTML", !buildFindingsChaseEmail({ ownerName: "A", chaserName: "B", findings: [{ audit_number: "X", reference: "<script>x</script>", category: "OFI", due_date: "2026-11-18" }], itemUrl: "https://e.test", now }).html.includes("<script>"));
