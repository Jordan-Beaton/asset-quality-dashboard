import { groupNcrsByOwner, isOwnerNeeded, type OwnerNcr } from "../../src/lib/ncrOwnerView";
import { buildNcrOwnerChaseEmail } from "../../src/lib/ncrOwnerChase";
import { check, ok, section } from "./harness";

const now = new Date("2026-12-08T10:00:00Z");
const n = (o: Partial<OwnerNcr>): OwnerNcr => ({ id: o.id || Math.random().toString(36).slice(2), number: "NCR-001", title: "T", severity: "Medium", owner: "Louise Harvey", status: "Open", due_date: "2027-03-01", ...o });

section("NCR by owner: who counts as a named owner");
check("blank is not named", isOwnerNeeded(""), true);
check("a team is not named", isOwnerNeeded("CMOS Management Team"), true);
check("a person is named", isOwnerNeeded("Louise Harvey"), false);
check("the word steam is not a team", isOwnerNeeded("Stean Mc"), false);

section("NCR by owner: grouping");
const rows = [
  n({ id: "a", number: "NCR-010", owner: "Louise Harvey", due_date: "2026-09-30", severity: "High" }),
  n({ id: "b", number: "NCR-011", owner: "Louise Harvey", due_date: "2026-12-01" }),
  n({ id: "c", number: "NCR-012", owner: "Louise Harvey", due_date: "2027-02-01" }),
  n({ id: "d", number: "NCR-013", owner: "CMOS Management Team", due_date: "2026-10-01" }),
  n({ id: "e", number: "NCR-014", owner: "", due_date: "2026-10-01" }),
  n({ id: "f", number: "NCR-015", owner: "Done Person", status: "Closed", due_date: "2026-01-01" }),
  n({ id: "g", number: "NCR-016", owner: "Amy Anderson", due_date: "2026-12-20" }),
];
const groups = groupNcrsByOwner(rows, {}, now);
check("closed NCRs are left out", groups.some((g) => g.owner === "Done Person"), false);
check("owner with most overdue is first", groups[0].owner, "Louise Harvey");
check("two overdue for Louise", groups[0].late.length, 2);
check("worst delay for Louise", groups[0].worstDays, 69);
check("one High for Louise", groups[0].high, 1);
check("worst NCR is listed first", groups[0].ncrs[0].number, "NCR-010");
check("both overdue NCRs can be chased", groups[0].chasable.map((x) => x.number).sort(), ["NCR-010", "NCR-011"]);
const team = groups.find((g) => g.owner === "CMOS Management Team");
check("a team owner is flagged and cannot be chased", [team?.named, team?.chasable.length], [false, 0]);
check("blank owner is grouped", groups.some((g) => g.owner === "No owner named" && !g.named), true);
check("a person with nothing overdue has nothing to chase", groups.find((g) => g.owner === "Amy Anderson")?.chasable.length, 0);
const chased = groupNcrsByOwner(rows, { a: "2026-12-05T10:00:00Z", b: "2026-11-20T10:00:00Z" }, now);
check("an NCR chased 3 days ago is skipped, one chased 18 days ago is not", chased[0].chasable.map((x) => x.number), ["NCR-011"]);
check("all chased recently leaves nothing to chase", groupNcrsByOwner(rows, { a: "2026-12-07T10:00:00Z", b: "2026-12-07T10:00:00Z" }, now)[0].chasable.length, 0);

section("NCR by owner: the Chase email");
const email = buildNcrOwnerChaseEmail({
  ownerName: "Louise Harvey",
  chaserName: "Jordan Beaton",
  ncrs: [
    { number: "NCR-011", title: "Second", severity: "Medium", due_date: "2026-12-01" },
    { number: "NCR-010", title: "First <b>x</b>", severity: "High", due_date: "2026-09-30" },
  ],
  itemUrl: "https://example.test/ncr-capa?view=register&group=owner&list=overdue",
  now,
});
check("subject counts the NCRs", email.subject, "Action needed: 2 NCRs are overdue");
check("one NCR is singular", buildNcrOwnerChaseEmail({ ownerName: "A", chaserName: "B", ncrs: [{ number: "NCR-1", title: "x", severity: "High", due_date: "2026-12-01" }], itemUrl: "https://e.test", now }).subject, "Action needed: 1 NCR is overdue");
ok("every NCR is listed with how late", email.html.includes("NCR-010") && email.html.includes("69 days late") && email.html.includes("NCR-011") && email.html.includes("7 days late"));
ok("the worst is first", email.html.indexOf("NCR-010") < email.html.indexOf("NCR-011"));
ok("a title cannot inject HTML", !email.html.includes("<b>x</b>") && email.html.includes("&lt;b&gt;x&lt;/b&gt;"));
ok("the link is the button and a plain link", email.html.split("https://example.test/ncr-capa?view=register&amp;group=owner&amp;list=overdue").length === 4);
ok("never says escalate", !/escalat/i.test(email.html + email.subject));
