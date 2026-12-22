// Runs every logic test. Usage: npm test
// The tests never reach a database or the live site. Some code loads the Supabase client when it is imported, so it is given a
// URL and key that point nowhere; any real call would simply fail.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-key-not-real";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const { summary } = await import("./harness");
for (const name of ["noi", "registry", "lookahead", "points", "jobs", "mrb", "ncrchase", "auditplan", "auditfindings", "ncrowner", "qualityoverview", "calendaragenda", "monthlyreport", "auditnumbering", "imagecompress", "clientreport", "ncreffectiveness", "microsoftlogin", "standardaccess", "observationedits", "internalitp", "itpsignoff"]) await import(`./${name}.test.mts`);
process.exit(summary());
