-- Keeping track of the Bandits (2026-12-01), for the Bandits sheet in the
-- VMF Records export, and so the sanctuary's own lists only count the
-- monkeys in our care:
--   status_from   where a monkey was when their status last changed
--                 ('wild', 'sanctuary', …): a Bandit found dead or missing
--                 in the wild (from 'wild') isn't a sanctuary death or
--                 missing monkey
--   joined_wild   added as Wild with an Arrival Date: a newcomer who
--                 joined the Bandits (not an arrival into our care)
-- Set by the database: status_from on every status change (not deleting or
-- restoring), joined_wild when a monkey is added.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs wild-status.sql first.

begin;

alter table public.monkeys
    add column if not exists status_from text,
    add column if not exists joined_wild boolean not null default false;

------------------------------------------------------------------------
-- Status changes (as wild-status.sql), now noting where they were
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
    -- Admins; editors only Release to Wild, and Wild ↔ Sanctuary
    if not public.is_admin() and not (
        (old.status = 'sanctuary' and new.status in ('released', 'wild'))
        or (old.status = 'wild' and new.status = 'sanctuary')
    ) then
        raise exception 'Only admins can change a monkey''s status' using errcode = '42501';
    end if;
    -- Deleted, or restored from deleted: nothing else changes
    if new.status = 'deleted' or old.status = 'deleted' then
        return new;
    end if;
    -- Where they were (a Bandit found dead in the wild: 'wild')
    new.status_from := old.status;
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
-- A new monkey added as Wild with an Arrival Date: joined the Bandits
------------------------------------------------------------------------
create or replace function private.set_joined_wild()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.joined_wild := new.status = 'wild' and new.arrival_date is not null;
    return new;
end;
$$;
revoke all on function private.set_joined_wild() from public, anon, authenticated;

drop trigger if exists monkeys_set_joined_wild on public.monkeys;
create trigger monkeys_set_joined_wild
    before insert on public.monkeys
    for each row execute function private.set_joined_wild();

commit;

-- Check: should say "ready"
select case when exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'monkeys' and column_name = 'joined_wild'
) then 'ready' else 'not updated' end as bandits_tracking;
