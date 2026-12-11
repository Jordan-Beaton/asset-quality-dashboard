-- Optional one-line "key message" on an HSE observation, printed on the front page of the client report.
-- Additive and safe to run more than once. The screen only shows and saves the field once this column exists.
alter table public.hse_observations
add column if not exists key_message text;
