-- NCR record extras (Concept A: guided record).
-- Adds optional fields to the NCR record. Safe to run more than once. Nothing is changed or removed.
-- Run this in the Supabase SQL editor BEFORE the matching IMS update goes live.
-- Until it has been run, the IMS hides the new fields and works exactly as before.

alter table public.ncrs add column if not exists supplier text;
alter table public.ncrs add column if not exists raised_by text;
alter table public.ncrs add column if not exists disposition text;
alter table public.ncrs add column if not exists quantity_affected text;
alter table public.ncrs add column if not exists containment_by text;
alter table public.ncrs add column if not exists containment_on date;
alter table public.ncrs add column if not exists repeat_of text;
alter table public.ncrs add column if not exists effectiveness_check text;
alter table public.ncrs add column if not exists effectiveness_checker text;
alter table public.ncrs add column if not exists internal_hours numeric;
alter table public.ncrs add column if not exists cost_amount numeric;
