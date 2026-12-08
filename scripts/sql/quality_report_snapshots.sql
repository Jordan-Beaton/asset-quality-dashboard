-- Monthly report snapshots: one row per month holding the headline Quality figures as they stood when that month's report was saved.
-- This is what lets the Monthly Management Report show "last month" and "change".
-- Safe to run more than once. Nothing existing is changed or removed.
-- Run this in the Supabase SQL editor BEFORE the matching IMS update goes live.
-- Until it has been run, the report works as before and shows dashes for last month and change.

create table if not exists public.quality_report_snapshots (
  period text primary key check (period ~ '^[0-9]{4}-[0-9]{2}$'),
  figures jsonb not null,
  taken_by text,
  taken_at timestamptz not null default now()
);

alter table public.quality_report_snapshots enable row level security;

drop policy if exists "quality_report_snapshots_select_all" on public.quality_report_snapshots;
drop policy if exists "quality_report_snapshots_insert_all" on public.quality_report_snapshots;
drop policy if exists "quality_report_snapshots_update_all" on public.quality_report_snapshots;

create policy "quality_report_snapshots_select_all"
on public.quality_report_snapshots
for select
to authenticated
using (true);

create policy "quality_report_snapshots_insert_all"
on public.quality_report_snapshots
for insert
to authenticated
with check (true);

create policy "quality_report_snapshots_update_all"
on public.quality_report_snapshots
for update
to authenticated
using (true)
with check (true);
