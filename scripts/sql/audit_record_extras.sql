-- Audit record extras (Audit workspace: scope, closing meeting notes, conclusion).
-- Adds three optional text fields to each audit so the audit report can carry them.
-- Safe to run more than once. Nothing existing is changed or removed.
-- Run this in the Supabase SQL editor BEFORE the matching IMS update goes live.
-- Until it has been run, the IMS does not show these fields and works exactly as before.

alter table public.audits add column if not exists scope text;
alter table public.audits add column if not exists closing_notes text;
alter table public.audits add column if not exists conclusion text;
