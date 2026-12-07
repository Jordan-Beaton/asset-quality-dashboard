// A tiny test harness: check(name, got, want) prints PASS or FAIL, and summary() gives the exit code.
let failures = 0;
let passes = 0;

export function section(title: string) { console.log(`\n== ${title}`); }

export function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passes += 1; else failures += 1;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`);
}

export function ok(name: string, condition: unknown, detail = "") { check(name + (condition || !detail ? "" : ` (${detail})`), Boolean(condition), true); }

export function summary() {
  console.log(`\n${passes} passed, ${failures} failed`);
  return failures ? 1 : 0;
}
