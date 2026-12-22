-- Internal ITPs, part 1: an uploaded plan, one checklist per run, and its steps.
-- Additive and safe to run more than once. project_key is null for an Enshore internal ITP that belongs to no project.
create table if not exists public.internal_itps (
  id uuid primary key default gen_random_uuid(),
  project_key text,
  title text not null,
  doc_number text,
  revision text,
  file_name text,
  file_path text,
  own_party text,
  parties jsonb not null default '[]'::jsonb,
  code_kinds jsonb not null default '{}'::jsonb,
  created_by_email text,
  created_by_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.internal_itp_runs (
  id uuid primary key default gen_random_uuid(),
  itp_id uuid not null references public.internal_itps(id) on delete cascade,
  label text not null,
  position integer not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.internal_itp_run_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.internal_itp_runs(id) on delete cascade,
  position integer not null,
  stage text,
  step_number text,
  activity text not null,
  method text,
  location text,
  role text,
  timing text,
  acceptance text,
  reference text,
  record_required text,
  party_codes jsonb not null default '{}'::jsonb,
  point_kind text not null default 'none',
  assigned_to text,
  reconfirm boolean not null default false,
  state text not null default 'Not started',
  updated_at timestamptz not null default now()
);

create index if not exists internal_itps_project_idx on public.internal_itps (project_key);
create index if not exists internal_itp_runs_itp_idx on public.internal_itp_runs (itp_id, position);
create index if not exists internal_itp_run_steps_run_idx on public.internal_itp_run_steps (run_id, position);

do $$
declare
  t text;
begin
  foreach t in array array['internal_itps', 'internal_itp_runs', 'internal_itp_run_steps'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (true)', t || '_delete', t);
  end loop;
end $$;

-- Revisions: a new upload supersedes the previous one, which is kept with its checklists. Safe to run again on an existing setup.
alter table public.internal_itps
add column if not exists supersedes_id uuid references public.internal_itps(id) on delete set null,
add column if not exists superseded_at timestamptz;
