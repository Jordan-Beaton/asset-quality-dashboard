-- NCR history (Concept A history panel and Concept B Chase email).
-- Keeps a plain log of what happened to each NCR: raised, owner/status/severity/due date changes, and every Chase email.
-- Safe to run more than once. Nothing existing is changed or removed.
-- Run this in the Supabase SQL editor BEFORE the matching IMS update goes live.
-- Until it has been run, the IMS hides the history panel and the Chase button and works exactly as before.

create table if not exists public.ncr_history (
  id uuid primary key default gen_random_uuid(),
  ncr_id uuid not null references public.ncrs(id) on delete cascade,
  event text not null,
  detail text,
  actor text,
  created_at timestamptz not null default now()
);

create index if not exists ncr_history_ncr_idx on public.ncr_history (ncr_id, created_at desc);

alter table public.ncr_history enable row level security;

drop policy if exists "ncr_history_select_all" on public.ncr_history;
drop policy if exists "ncr_history_insert_all" on public.ncr_history;

create policy "ncr_history_select_all"
on public.ncr_history
for select
to authenticated
using (true);

create policy "ncr_history_insert_all"
on public.ncr_history
for insert
to authenticated
with check (true);
