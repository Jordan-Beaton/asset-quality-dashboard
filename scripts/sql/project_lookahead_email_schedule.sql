-- Supabase runs the weekly Wadden Sea lookahead email schedule (Vercel's free plan cannot be relied on to run it on time).
-- Run once in the Supabase SQL editor. Before running:
--   1. In Vercel (Settings > Environment Variables) add LOOKAHEAD_TRIGGER_KEY with a long random value, then redeploy.
--   2. Replace PASTE_THE_SAME_KEY_HERE below (once) with that same value.
-- The email goes out on Wednesdays from midday UK time. Checks run at :00 and :30 from 11:00 to 13:30 UTC, so it is on time in winter (GMT)
-- and summer (BST). The app sends it only once a day, so the extra checks are safe, and each one is recorded on the card.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Lets the card show when the schedule last checked and what it decided.
alter table public.project_lookahead_email_settings add column if not exists last_checked_at timestamptz;
alter table public.project_lookahead_email_settings add column if not exists last_check_note text;

-- Replace any earlier version of this schedule.
select cron.unschedule(jobid) from cron.job where jobname = 'wadden-sea-lookahead-email';

select cron.schedule(
  'wadden-sea-lookahead-email',
  '0,30 11-13 * * 3',
  $job$
  select net.http_get(
    url := 'https://asset-quality-dashboard.vercel.app/api/projects/lookahead-email',
    headers := jsonb_build_object('x-lookahead-key', 'PASTE_THE_SAME_KEY_HERE'),
    timeout_milliseconds := 55000
  );
  $job$
);
