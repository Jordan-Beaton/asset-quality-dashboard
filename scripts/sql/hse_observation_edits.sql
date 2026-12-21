-- History of edits to raised HSE observations: who changed what, when, why, and the before and after wording.
-- Additive and safe to run more than once. The screen only offers Edit details once this table exists, so a change
-- can never be saved without being recorded. There are deliberately no update or delete policies: the history is permanent.
create table if not exists public.hse_observation_edits (
  id uuid primary key default gen_random_uuid(),
  observation_id uuid not null references public.hse_observations(id) on delete cascade,
  edited_at timestamptz not null default now(),
  edited_by text,
  edited_by_email text,
  reason text not null,
  changes jsonb not null default '[]'::jsonb,
  photo_names text[] not null default '{}'
);

create index if not exists hse_observation_edits_observation_idx on public.hse_observation_edits (observation_id, edited_at desc);

alter table public.hse_observation_edits enable row level security;

drop policy if exists "hse_observation_edits_select_authenticated" on public.hse_observation_edits;
drop policy if exists "hse_observation_edits_insert_authenticated" on public.hse_observation_edits;

create policy "hse_observation_edits_select_authenticated"
on public.hse_observation_edits for select to authenticated using (true);

create policy "hse_observation_edits_insert_authenticated"
on public.hse_observation_edits for insert to authenticated with check (true);
