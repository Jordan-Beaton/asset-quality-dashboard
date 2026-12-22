-- Internal ITPs, part 2: sign-off with evidence. Additive and safe to run more than once. Run internal_itp.sql first.
alter table public.internal_itp_run_steps
add column if not exists signed_by_name text,
add column if not exists signed_by_email text,
add column if not exists signed_at timestamptz,
add column if not exists sign_note text,
add column if not exists no_evidence boolean not null default false,
add column if not exists past_hold boolean not null default false;

create table if not exists public.internal_itp_step_files (
  id uuid primary key default gen_random_uuid(),
  step_id uuid not null references public.internal_itp_run_steps(id) on delete cascade,
  file_name text not null,
  file_path text not null,
  file_size bigint,
  content_type text,
  uploaded_by text,
  uploaded_at timestamptz not null default now()
);

-- Every sign-off and reopening. The id is chosen by the phone, so sending the same one twice cannot record it twice.
create table if not exists public.internal_itp_step_events (
  id uuid primary key default gen_random_uuid(),
  step_id uuid not null references public.internal_itp_run_steps(id) on delete cascade,
  action text not null,
  note text,
  by_name text,
  by_email text,
  happened_at timestamptz not null default now(),
  no_evidence boolean not null default false,
  past_hold boolean not null default false,
  received_at timestamptz not null default now()
);

create index if not exists internal_itp_step_files_step_idx on public.internal_itp_step_files (step_id);
create index if not exists internal_itp_step_events_step_idx on public.internal_itp_step_events (step_id, happened_at);

alter table public.internal_itp_step_files enable row level security;
alter table public.internal_itp_step_events enable row level security;

drop policy if exists "internal_itp_step_files_select" on public.internal_itp_step_files;
drop policy if exists "internal_itp_step_files_insert" on public.internal_itp_step_files;
create policy "internal_itp_step_files_select" on public.internal_itp_step_files for select to authenticated using (true);
create policy "internal_itp_step_files_insert" on public.internal_itp_step_files for insert to authenticated with check (true);

-- No update or delete policies: the history of who signed what is permanent.
drop policy if exists "internal_itp_step_events_select" on public.internal_itp_step_events;
drop policy if exists "internal_itp_step_events_insert" on public.internal_itp_step_events;
create policy "internal_itp_step_events_select" on public.internal_itp_step_events for select to authenticated using (true);
create policy "internal_itp_step_events_insert" on public.internal_itp_step_events for insert to authenticated with check (true);
