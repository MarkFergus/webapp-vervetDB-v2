-- Born Here: their Arrival Date is their Birth Date (2026-11-21)
-- Monkeys already marked Born Here with a birth date but no arrival date
-- get their birth date as their arrival date (so they count in Monkey
-- Intake), and no Condition Received (it doesn't fit them). Arrival dates
-- already filled in are left as they are. From now on the app keeps the
-- two dates in step.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs arrival-details.sql, arrival-condition.sql, birth-date.sql and
-- born-here.sql first.

-- 1. Check first (read-only): who will change
select name, status, birth_date, arrival_date, arrival_condition
from public.monkeys
where arrival_reason = 'born_here'
  and ((arrival_date is null and birth_date is not null) or arrival_condition is not null)
order by name;

-- 2. The update
update public.monkeys set
    arrival_date = coalesce(arrival_date, birth_date),
    arrival_condition = null
where arrival_reason = 'born_here'
  and ((arrival_date is null and birth_date is not null) or arrival_condition is not null);

-- Check: should be 0 (Born Here monkeys with a birth date, still no arrival date)
select count(*) as still_missing
from public.monkeys
where arrival_reason = 'born_here' and arrival_date is null and birth_date is not null;
