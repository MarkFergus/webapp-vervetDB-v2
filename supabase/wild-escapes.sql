-- A Bandit's stay can end in an escape (2026-12-01): a sanctuary monkey who
-- escapes and joins the Bandits isn't In Sanctuary any more (they're Wild),
-- and counts as Escaped in Monkey Intake and Export Records, as any escape.
--   wild_rescues.ended_as   'released' (back to Wild after treatment: as
--                           before) or 'escaped' (left on their own)
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs wild-status.sql first.

begin;

alter table public.wild_rescues
    add column if not exists ended_as text not null default 'released';

alter table public.wild_rescues drop constraint if exists wild_rescues_ended_as_check;
alter table public.wild_rescues
    add constraint wild_rescues_ended_as_check check (ended_as in ('released', 'escaped'));

commit;

-- Check: should say "ready"
select case when exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'wild_rescues' and column_name = 'ended_as'
) then 'ready' else 'not updated' end as wild_escapes;
