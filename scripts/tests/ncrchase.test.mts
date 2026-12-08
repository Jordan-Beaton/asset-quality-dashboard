import { buildChaseEmail, daysPastDue, nextChaseAllowed, CHASE_GAP_DAYS } from "../../src/lib/ncrChase";
import { check, ok, section } from "./harness";

const now = new Date("2026-12-07T10:00:00Z");

section("NCR Chase: how late is it");
check("overdue counts whole days", daysPastDue("2026-09-30", now), 68);
check("due today is 0", daysPastDue("2026-12-07", now), 0);
check("not yet due is negative", daysPastDue("2026-12-14", now), -7);
check("no due date gives null", daysPastDue(null, now), null);
check("a full timestamp works too", daysPastDue("2026-12-06T23:00:00Z", now), 1);

section("NCR Chase: at most once every 7 days");
check("the gap is 7 days", CHASE_GAP_DAYS, 7);
check("never chased can be chased now", nextChaseAllowed(null, now), null);
check("chased 8 days ago can be chased now", nextChaseAllowed("2026-11-29T10:00:00Z", now), null);
check("chased 2 days ago must wait", nextChaseAllowed("2026-12-05T10:00:00Z", now)?.toISOString(), "2026-12-12T10:00:00.000Z");
check("a bad date does not block", nextChaseAllowed("not a date", now), null);

section("NCR Chase: the email");
const base = { ncrNumber: "NCR-006", title: "No formal risk assessment training for crew", severity: "Medium", ownerName: "Alex Owner", chaserName: "Jordan Beaton", itemUrl: "https://example.test/ncr-capa?view=register&selected=abc", now };
const late = buildChaseEmail({ ...base, dueDate: "2026-09-30" });
check("overdue subject says how many days", late.subject, "Action needed: NCR-006 is 68 days overdue");
check("one day late is singular", buildChaseEmail({ ...base, dueDate: "2026-12-06" }).subject, "Action needed: NCR-006 is 1 day overdue");
check("due soon says so", buildChaseEmail({ ...base, dueDate: "2026-12-10" }).subject, "Reminder: NCR-006 is due in 3 days");
check("due today says so", buildChaseEmail({ ...base, dueDate: "2026-12-07" }).subject, "Reminder: NCR-006 is due today");
check("far in the future is a plain reminder", buildChaseEmail({ ...base, dueDate: "2027-03-01" }).subject, "Reminder: NCR-006 is still open");
check("no due date is a plain reminder", buildChaseEmail({ ...base, dueDate: null }).subject, "Reminder: NCR-006 is still open");
ok("the owner, title, due date and link are in the email", ["Alex Owner", "No formal risk assessment training for crew", "30 September 2026", "https://example.test/ncr-capa?view=register&amp;selected=abc", "Sent by Jordan Beaton"].every((t) => late.html.includes(t)));
ok("it asks for what is needed", late.html.includes("What we need from you") && late.html.includes("new due date with a reason"));
const tricky = buildChaseEmail({ ...base, title: `<script>alert("x")</script> & more`, dueDate: "2026-09-30" });
ok("a title cannot inject HTML", !tricky.html.includes("<script>") && tricky.html.includes("&lt;script&gt;"));
ok("the email never says escalate", !/escalat/i.test(late.html + late.subject));
