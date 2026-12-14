-- Effectiveness review on an NCR: the outcome of checking that the corrective action worked.
-- Sits beside the existing effectiveness_check (when) and effectiveness_checker (who) columns.
-- Additive and safe to run more than once. The screen only shows the fields once these columns exist.
alter table public.ncrs
add column if not exists effectiveness_result text,
add column if not exists effectiveness_comments text,
add column if not exists effectiveness_checked_on date;
