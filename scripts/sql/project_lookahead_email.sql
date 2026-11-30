-- Weekly Wadden Sea eight-week lookahead email.
-- One row per project. Read by every signed-in user; written only through the server route
-- (app/api/projects/lookahead-email), which checks the person is an Admin or Manager.
-- Safe to re-run. Sending stays OFF (enabled = false) until you switch it on in Project Reports.
create table if not exists public.project_lookahead_email_settings (
  project_key text primary key,
  enabled boolean not null default false,
  recipients jsonb not null default '[]'::jsonb,   -- [{ "email": "...", "name": "..." }]
  send_weekday integer not null default 3 check (send_weekday between 1 and 7), -- 1 = Monday ... 7 = Sunday (3 = Wednesday)
  send_hour integer not null default 12 check (send_hour between 0 and 23),     -- UK local time
  last_sent_on date,                                -- UK date of the last scheduled send (stops a double send)
  last_sent_at timestamptz,
  last_status text,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.project_lookahead_email_settings enable row level security;

drop policy if exists project_lookahead_email_settings_select on public.project_lookahead_email_settings;
create policy project_lookahead_email_settings_select on public.project_lookahead_email_settings
  for select to authenticated using (true);

insert into public.project_lookahead_email_settings (project_key)
values ('wadden-sea')
on conflict (project_key) do nothing;
