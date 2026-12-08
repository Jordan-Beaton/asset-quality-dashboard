-- Audit finding history (Findings closure board: Chase owner).
-- Keeps a plain log of what happened to each audit finding, starting with every Chase email.
-- Safe to run more than once. Nothing existing is changed or removed.
-- Run this in the Supabase SQL editor BEFORE the matching IMS update goes live.
-- Until it has been run, the IMS hides the Chase button on findings and works exactly as before.

create table if not exists public.audit_finding_history (
  id uuid primary key default gen_random_uuid(),
  finding_id uuid not null references public.audit_findings(id) on delete cascade,
  event text not null,
  detail text,
  actor text,
  created_at timestamptz not null default now()
);

create index if not exists audit_finding_history_finding_idx on public.audit_finding_history (finding_id, created_at desc);

alter table public.audit_finding_history enable row level security;

drop policy if exists "audit_finding_history_select_all" on public.audit_finding_history;
drop policy if exists "audit_finding_history_insert_all" on public.audit_finding_history;

create policy "audit_finding_history_select_all"
on public.audit_finding_history
for select
to authenticated
using (true);

create policy "audit_finding_history_insert_all"
on public.audit_finding_history
for insert
to authenticated
with check (true);
