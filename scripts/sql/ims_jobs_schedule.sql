-- Supabase runs the IMS scheduled jobs on the minute (Vercel's free plan only promises "sometime in the hour").
-- Run AFTER ims_jobs.sql, once, in the Supabase SQL editor. Before running:
--   1. In Vercel (Settings > Environment Variables) add JOBS_TRIGGER_KEY with a long random value, then redeploy.
--      A value can be made with:  [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')   (PowerShell)
--   2. Replace PASTE_THE_SAME_KEY_HERE below (three times) with that same value.
-- Every job is safe to run more than once: the weekly email sends once a day at most and ITP reminders once a day per ITP.
-- Vercel's own scheduler stays switched on as a backup, so nothing is lost if this is not run.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid) from cron.job where jobname in ('ims-weekly-lookahead', 'ims-itp-reminders', 'ims-job-watchdog', 'wadden-sea-lookahead-email');

-- Weekly lookahead email: Wednesdays, checked every half hour from 11:00 to 13:30 UTC. The app sends it once, from 12:00 UK time,
-- so it is on time in winter (GMT) and summer (BST) and a missed check is covered by the next.
select cron.schedule('ims-weekly-lookahead', '0,30 11-13 * * 3', $job$
  select net.http_get(url := 'https://asset-quality-dashboard.vercel.app/api/jobs/weekly-lookahead',
    headers := jsonb_build_object('x-job-key', 'PASTE_THE_SAME_KEY_HERE', 'x-job-trigger', 'supabase'), timeout_milliseconds := 55000);
$job$);

-- ITP reminders: weekday mornings, 07:30 UTC.
select cron.schedule('ims-itp-reminders', '30 7 * * 1-5', $job$
  select net.http_get(url := 'https://asset-quality-dashboard.vercel.app/api/jobs/itp-reminders',
    headers := jsonb_build_object('x-job-key', 'PASTE_THE_SAME_KEY_HERE', 'x-job-trigger', 'supabase'), timeout_milliseconds := 55000);
$job$);

-- Watchdog: every day at 14:30 UTC. Emails the alert list if a job has not run when it should.
select cron.schedule('ims-job-watchdog', '30 14 * * *', $job$
  select net.http_get(url := 'https://asset-quality-dashboard.vercel.app/api/jobs/job-watchdog',
    headers := jsonb_build_object('x-job-key', 'PASTE_THE_SAME_KEY_HERE', 'x-job-trigger', 'supabase'), timeout_milliseconds := 55000);
$job$);
