-- Deleted monkeys can be restored (2026-12-01). Delete on a monkey's Full
-- Profile no longer removes them: they become "deleted" and are hidden from
-- everyone (the lists, search, statistics, reports, the Monkey Archive's
-- other lists, and every record list that looks them up). Admins see them in
-- the Monkey Archive's Deleted list, where they can:
--   Restore         back to what they were (at the sanctuary, or archived:
--                   released, deceased, escaped, missing), records and all
--   Delete Forever  the real delete (only once their name is typed): the
--                   monkey and everything about them, as Delete used to
--   deleted_from        their status before (what Restore brings back)
--   deleted_at / deleted_by / deleted_by_name   when, and who
-- Deleting and restoring don't add a Status record, and leave their status
-- date and details as they were. Only admins can do any of it (the database
-- checks), through the functions below; nobody can delete a monkey directly
-- any more.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs monkey-archive.sql, archive-staff.sql and roles.sql first (they've run).

begin;

------------------------------------------------------------------------
-- The "deleted" status, and when, who, and what they were before
------------------------------------------------------------------------
alter table public.monkeys drop constraint if exists monkeys_status_check;
alter table public.monkeys
    add constraint monkeys_status_check
        check (status in ('sanctuary', 'released', 'deceased', 'escaped', 'missing', 'deleted'));

alter table public.monkeys
    add column if not exists deleted_from text,
    add column if not exists deleted_at timestamptz,
    add column if not exists deleted_by uuid references auth.users (id) on delete set null,
    add column if not exists deleted_by_name text;

------------------------------------------------------------------------
-- Reading: deleted monkeys are hidden from everyone (admins see them only
-- through public.deleted_monkeys() below). Otherwise as before: the
-- sanctuary's monkeys for anyone, the archived ones for staff.
------------------------------------------------------------------------
drop policy if exists "Anyone can read sanctuary monkeys, staff all" on public.monkeys;
drop policy if exists "Anyone can read sanctuary monkeys, staff all but deleted" on public.monkeys;
create policy "Anyone can read sanctuary monkeys, staff all but deleted"
    on public.monkeys for select
    to anon, authenticated
    using (status <> 'deleted' and (status = 'sanctuary' or (select public.can_log_maintenance())));

-- Deleting for good: only through public.delete_monkey_forever()
drop policy if exists "Admins can delete monkeys" on public.monkeys;

------------------------------------------------------------------------
-- Status changes (as monkey-archive.sql), but deleting and restoring add
-- no Status record and leave the status date, details and whereabouts alone
------------------------------------------------------------------------
create or replace function private.change_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.status is not distinct from old.status then
        return new;
    end if;
    -- Admins; editors only Release to Wild
    if not public.is_admin() and not (old.status = 'sanctuary' and new.status = 'released') then
        raise exception 'Only admins can change a monkey''s status' using errcode = '42501';
    end if;
    -- Deleted, or restored from deleted: nothing else changes
    if new.status = 'deleted' or old.status = 'deleted' then
        return new;
    end if;
    -- (no date given: today)
    new.status_on := coalesce(new.status_on, current_date);
    -- Leaving the sanctuary: a stay in Sickbay or an introcage ends
    if new.status <> 'sanctuary' then
        new.in_sickbay := false;
        new.sickbay_since := null;
        new.sickbay_note := null;
        new.stay_introcage_id := null;
        new.stay_since := null;
        new.stay_note := null;
    end if;
    insert into public.monkey_records
        (monkey_id, section, record_date, category, details, logged_by, logged_by_name)
    values
        (new.id, 'rehabilitation', new.status_on, 'status',
         btrim(left('Status changed from ' || initcap(old.status) || ' to ' || initcap(new.status)
                    || coalesce(': ' || nullif(btrim(new.status_details), ''), ''), 1000)),
         auth.uid(), public.my_name());
    return new;
end;
$$;
revoke all on function private.change_status() from public, anon, authenticated;

------------------------------------------------------------------------
-- Delete (the Full Profile's Delete): hidden, restorable
--   select public.delete_monkey(12);
------------------------------------------------------------------------
create or replace function public.delete_monkey(target bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Only admins can delete monkeys' using errcode = '42501';
    end if;
    update public.monkeys
    set deleted_from = status, status = 'deleted', deleted_at = now(),
        deleted_by = auth.uid(), deleted_by_name = public.my_name()
    where id = target and status <> 'deleted';
    if not found then
        raise exception 'That monkey wasn''t found (already deleted?)' using errcode = 'P0002';
    end if;
end;
$$;
revoke all on function public.delete_monkey(bigint) from public, anon;
grant execute on function public.delete_monkey(bigint) to authenticated;

------------------------------------------------------------------------
-- The Deleted list (admins): every deleted monkey, newest first
------------------------------------------------------------------------
create or replace function public.deleted_monkeys()
returns setof public.monkeys
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Only admins can see deleted monkeys' using errcode = '42501';
    end if;
    return query
        select * from public.monkeys where status = 'deleted' order by deleted_at desc nulls last, id desc;
end;
$$;
revoke all on function public.deleted_monkeys() from public, anon;
grant execute on function public.deleted_monkeys() to authenticated;

------------------------------------------------------------------------
-- Restore (admins): back to what they were → the monkey
------------------------------------------------------------------------
create or replace function public.restore_monkey(target bigint)
returns setof public.monkeys
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Only admins can restore monkeys' using errcode = '42501';
    end if;
    return query
        update public.monkeys
        set status = coalesce(deleted_from, 'sanctuary'), deleted_from = null, deleted_at = null,
            deleted_by = null, deleted_by_name = null
        where id = target and status = 'deleted'
        returning *;
    if not found then
        raise exception 'That monkey isn''t in the Deleted list' using errcode = 'P0002';
    end if;
end;
$$;
revoke all on function public.restore_monkey(bigint) from public, anon;
grant execute on function public.restore_monkey(bigint) to authenticated;

------------------------------------------------------------------------
-- Delete Forever (admins): only a deleted monkey, and only with their name
-- typed (as a check). The monkey and everything about them goes, as Delete
-- used to.
------------------------------------------------------------------------
create or replace function public.delete_monkey_forever(target bigint, confirm_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Only admins can delete monkeys' using errcode = '42501';
    end if;
    delete from public.monkeys
    where id = target and status = 'deleted' and lower(btrim(name)) = lower(btrim(confirm_name));
    if not found then
        raise exception 'Not deleted: the name didn''t match, or they aren''t in the Deleted list' using errcode = 'P0002';
    end if;
end;
$$;
revoke all on function public.delete_monkey_forever(bigint, text) from public, anon;
grant execute on function public.delete_monkey_forever(bigint, text) to authenticated;

commit;

-- Check: should say "ready"
select case when exists (
    select 1 from pg_proc where proname = 'delete_monkey_forever'
) and exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'monkeys'
      and policyname = 'Anyone can read sanctuary monkeys, staff all but deleted'
) then 'ready' else 'not updated' end as deleted_monkeys;
