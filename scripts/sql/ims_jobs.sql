-- Scheduled jobs: a log of every run and the alert list, shown on Admin / Settings, Scheduled Jobs.
-- Run once in the Supabase SQL editor. It only adds two tables; nothing existing changes, and the jobs keep running whether or not
-- this has been run (the log is simply empty until it is).

create table if not exists public.ims_job_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null,
  trigger text not null default 'unknown',   -- supabase, vercel, manual or unknown
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean not null default true,
  outcome text,
  detail jsonb
);
create index if not exists ims_job_runs_job_idx on public.ims_job_runs (job, started_at desc);

create table if not exists public.ims_job_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Only the app's server (service role) reads or writes these, so there are no policies for signed-in users.
alter table public.ims_job_runs enable row level security;
alter table public.ims_job_settings enable row level security;

-- Keep the log from growing for ever: forget runs older than a year.
create or replace function public.ims_job_runs_trim() returns trigger language plpgsql as $$
begin
  delete from public.ims_job_runs where started_at < now() - interval '365 days';
  return null;
end $$;
drop trigger if exists ims_job_runs_trim_trg on public.ims_job_runs;
create trigger ims_job_runs_trim_trg after insert on public.ims_job_runs for each statement execute function public.ims_job_runs_trim();
