import { buildLookaheadHtml, buildLookaheadPdf, londonNow, lookaheadWindow, summarise, type LookaheadRecord } from "../../src/lib/lookaheadEmail";
import { check, ok, section } from "./harness";

const rec = (over: Partial<LookaheadRecord>): LookaheadRecord => ({ packageName: "", supplier: "Stalkon", itpReference: "ITP-1", activity: "Pressure test", type: "H", date: "2026-12-03", noi: "046", location: "Yard", hours: "2h", status: "Planned", ...over });

section("UK time (winter GMT and summer BST)");
check("winter: 12:00 UTC is 12:00 UK, Wednesday", londonNow(new Date("2026-12-02T12:00:00Z")), { date: "2026-12-02", weekday: 3, hour: 12 });
check("summer: 11:00 UTC is 12:00 UK, Wednesday", londonNow(new Date("2026-07-01T11:00:00Z")), { date: "2026-07-01", weekday: 3, hour: 12 });
check("just before midnight in summer is already the next UK day", londonNow(new Date("2026-07-01T23:30:00Z")).date, "2026-07-02");

section("The eight-week window");
const w = lookaheadWindow("2026-12-02");
check("starts on the Monday of this week", w.start, "2026-11-30");
check("has eight weeks, ending 55 days on", [w.weeks.length, w.end], [8, "2027-01-24"]);

section("Summary and the email");
const records = [rec({ type: "H", noi: "046" }), rec({ type: "W", noi: "" }), rec({ type: "W/H", date: "2026-12-10", status: "Completed", noi: "" })];
const s = summarise(records, w);
check("counts holds, witnesses and outstanding NOIs", [s.total, s.hold, s.witness, s.noiOutstanding], [3, 2, 2, 1]);
check("counts inspections per week", s.perWeek.slice(0, 2).map((x) => x.count), [2, 1]);
const empty = buildLookaheadHtml("Wadden Sea", [], w);
ok("an empty window says so in the email", /no scheduled inspections planned/i.test(empty));
ok("a test email carries the test banner", /test/i.test(buildLookaheadHtml("Wadden Sea", records, w, true)));
ok("a normal email does not", !/This is a test/i.test(buildLookaheadHtml("Wadden Sea", records, w, false)));
ok("the email names the project and a supplier", /Wadden Sea/.test(buildLookaheadHtml("Wadden Sea", records, w)) && /Stalkon/.test(buildLookaheadHtml("Wadden Sea", records, w)));
const pdf = buildLookaheadPdf("Wadden Sea", records, w);
check("the PDF is a real PDF", pdf.subarray(0, 4).toString(), "%PDF");
check("an empty PDF is still a real PDF", buildLookaheadPdf("Wadden Sea", [], w).subarray(0, 4).toString(), "%PDF");
