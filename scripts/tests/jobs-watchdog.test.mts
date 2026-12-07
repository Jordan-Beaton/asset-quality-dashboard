import { evaluateProblems, verifyJobCaller, type JobRun } from "../../src/lib/jobs";
import { callerTrigger, withJobLog } from "../../src/lib/jobLog";

const run = (job: string, iso: string, ok = true, outcome = "ok"): JobRun => ({ id: `${job}${iso}`, job, trigger: "vercel", started_at: iso, finished_at: iso, ok, outcome });
const la = (over: Partial<{ enabled: boolean; recipients: number; last_sent_on: string | null }> = {}) => ({ enabled: true, recipients: 6, send_weekday: 3, send_hour: 12, last_sent_on: null as string | null, ...over });
let failures = 0;
const check = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failures += 1; console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const texts = (input: Parameters<typeof evaluateProblems>[0]) => evaluateProblems(input).map((p) => p.job);

// 2 Dec 2026 is a Wednesday (GMT: UK time = UTC)
const wed = (hhmm: string) => new Date(`2026-12-02T${hhmm}:00Z`);
check("Wednesday 13:00, email not sent yet: too early to worry", texts({ now: wed("13:00"), runs: [], lookahead: la() }), []);
check("Wednesday 14:30, not sent, scheduler never ran: problem", texts({ now: wed("14:30"), runs: [], lookahead: la() }), ["weekly-lookahead"]);
check("Wednesday 14:30, sent today: fine", texts({ now: wed("14:30"), runs: [run("weekly-lookahead", "2026-12-02T12:01:00Z")], lookahead: la({ last_sent_on: "2026-12-02" }) }), []);
check("Wednesday 14:30, switched off: fine", texts({ now: wed("14:30"), runs: [], lookahead: la({ enabled: false }) }), []);
check("Wednesday 14:30, no recipients: fine", texts({ now: wed("14:30"), runs: [], lookahead: la({ recipients: 0 }) }), []);
check("Thursday: weekly email not expected", texts({ now: new Date("2026-12-03T14:30:00Z"), runs: [], lookahead: la() }), []);
check("Wednesday text says it checked in but did not send", evaluateProblems({ now: wed("14:30"), runs: [run("weekly-lookahead", "2026-12-02T12:01:00Z")], lookahead: la() })[0].text.startsWith("It checked in"), true);

// 3 Dec is a Thursday
const thu = (hhmm: string) => new Date(`2026-12-03T${hhmm}:00Z`);
check("ITP: ran before, not today, 10:30 weekday: problem", texts({ now: thu("10:30"), runs: [run("itp-reminders", "2026-12-02T07:31:00Z")], lookahead: null }), ["itp-reminders"]);
check("ITP: ran today: fine", texts({ now: thu("10:30"), runs: [run("itp-reminders", "2026-12-03T07:31:00Z")], lookahead: null }), []);
check("ITP: before 10:00: fine", texts({ now: thu("09:30"), runs: [run("itp-reminders", "2026-12-02T07:31:00Z")], lookahead: null }), []);
check("ITP: never ran (just switched on): no false alarm", texts({ now: thu("10:30"), runs: [], lookahead: null }), []);
check("ITP: Saturday: not expected", texts({ now: new Date("2026-12-05T10:30:00Z"), runs: [run("itp-reminders", "2026-12-04T07:31:00Z")], lookahead: null }), []);
check("Speak Up: daily, missed today: problem", texts({ now: new Date("2026-12-05T10:30:00Z"), runs: [run("speak-up-reminders", "2026-12-04T07:01:00Z")], lookahead: null }), ["speak-up-reminders"]);
check("A recent failed run is reported", texts({ now: thu("12:00"), runs: [run("itp-reminders", "2026-12-03T07:31:00Z", false, "Failed: boom")], lookahead: null }), ["itp-reminders"]);
check("A failed run from three days ago is not", texts({ now: thu("12:00"), runs: [run("itp-reminders", "2026-11-30T07:31:00Z", false, "Failed: boom"), run("itp-reminders", "2026-12-03T07:31:00Z")], lookahead: null }), []);

// British Summer Time: 1 Jul 2026 is a Wednesday; 12:00 UK = 11:00 UTC, so 13:30 UTC is 14:30 UK
const summer = (hhmm: string) => new Date(`2026-07-01T${hhmm}:00Z`);
check("Summer Wednesday 12:30 UTC (13:30 UK): too early", texts({ now: summer("12:30"), runs: [], lookahead: la() }), []);
check("Summer Wednesday 13:30 UTC (14:30 UK), not sent: problem", texts({ now: summer("13:30"), runs: [], lookahead: la() }), ["weekly-lookahead"]);


// ---- who may call a job
const req = (headers: Record<string, string>, url = "https://x.test/api/jobs/weekly-lookahead") => new Request(url, { headers });
delete process.env.CRON_SECRET; delete process.env.JOBS_TRIGGER_KEY; delete process.env.LOOKAHEAD_TRIGGER_KEY;
check("no secret configured: nobody is let in", verifyJobCaller(req({ authorization: "Bearer anything" })), false);
process.env.CRON_SECRET = "s3cret"; process.env.JOBS_TRIGGER_KEY = "k3y";
check("Vercel bearer token accepted", verifyJobCaller(req({ authorization: "Bearer s3cret" })), true);
check("Supabase trigger key accepted", verifyJobCaller(req({ "x-job-key": "k3y" })), true);
check("older lookahead key header still accepted", verifyJobCaller(req({ "x-lookahead-key": "k3y" })), true);
check("wrong bearer refused", verifyJobCaller(req({ authorization: "Bearer nope" })), false);
check("wrong key refused", verifyJobCaller(req({ "x-job-key": "nope" })), false);
check("no credentials refused", verifyJobCaller(req({})), false);
check("an empty key never matches", verifyJobCaller(req({ "x-job-key": "" })), false);

// ---- who called
check("trigger: named supabase", callerTrigger(req({ "x-job-trigger": "supabase" })), "supabase");
check("trigger: vercel user agent", callerTrigger(req({ "user-agent": "vercel-cron/1.0" })), "vercel");
check("trigger: pg_net user agent", callerTrigger(req({ "user-agent": "pg_net/0.9.2" })), "supabase");
check("trigger: unknown", callerTrigger(req({})), "unknown");

// ---- the log wrapper must never change what a route answers (no database configured here, so writing the run down fails quietly)
delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
let calls = 0;
const handler = (status: number, body: unknown) => async () => { calls += 1; return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }); };
const sum = () => "summary";
for (const [status, body] of [[200, { results: [{ outcome: "Sent to 6." }] }], [500, { error: "boom" }], [401, { error: "Not allowed." }]] as Array<[number, unknown]>) {
  calls = 0;
  const response = await withJobLog("weekly-lookahead", req({}), handler(status, body), sum);
  check(`wrapper keeps the ${status} answer unchanged`, { status: response.status, body: await response.json(), calls }, { status, body, calls: 1 });
}
calls = 0;
const dry = await withJobLog("weekly-lookahead", req({}, "https://x.test/api/projects/lookahead-email?dry=1"), handler(200, { dryRun: true }), sum);
check("wrapper leaves a dry run alone", { status: dry.status, calls }, { status: 200, calls: 1 });

console.log(failures ? `${failures} FAILED` : "ALL PASSED");
process.exit(failures ? 1 : 0);
