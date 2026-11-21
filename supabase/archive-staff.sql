-- Archived monkeys for staff, looking only (2026-11-21)
-- Staff (any role) can read monkeys no longer at the sanctuary (released,
-- deceased, escaped, missing), so the lists they're in (Vet Visits,
-- Vasectomies, Microchips, Latest News…) show their names, and their Full
-- Profile opens from there. Visitors (not signed in) still only see the
-- sanctuary's monkeys. Changing them stays admins only, and the Monkey
-- Archive list stays in the Admin Dashboard.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs monkey-archive.sql and roles.sql first.

begin;

drop policy if exists "Anyone can read sanctuary monkeys, admins all" on public.monkeys;
drop policy if exists "Anyone can read sanctuary monkeys, staff all" on public.monkeys;
create policy "Anyone can read sanctuary monkeys, staff all"
    on public.monkeys for select
    to anon, authenticated
    using (status = 'sanctuary' or (select public.can_log_maintenance()));

commit;

-- Check: should say "ready"
select case when exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'monkeys'
      and policyname = 'Anyone can read sanctuary monkeys, staff all'
) then 'ready' else 'not updated' end as archive_staff;
