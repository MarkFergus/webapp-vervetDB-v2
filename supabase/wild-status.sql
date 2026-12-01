-- Wild: the Bandits' status (2026-12-01). The Bandits live free around the
-- sanctuary, so they're no longer "In Sanctuary": they're Wild. When one's
-- brought in for treatment they're In Sanctuary (in Sickbay) until they go
-- back to their troop. Each trip in and out is a wild rescue, counted in
-- Monkey Intake, Export Records and Year End like any other arrival and
-- release.
--   monkeys.status     also 'wild' (visible to everyone, like 'sanctuary';
--                      not in the Monkey Archive)
--   wild_rescues       each trip: arrived_on, reason (injured / vasectomy),
--                      condition (healthy / injured / sick), details, then
--                      released_on and release_details once they're back
-- Bring In and back to Wild: editors and admins (the database checks), with
-- public.bring_in_wild() and public.release_wild() below. Each adds the
-- usual Status record ("Status changed from Wild to Sanctuary: …").
-- Every Bandit becomes Wild now (no Status records for that), and Crusty's
-- trip in September 2026 is added.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs deleted-monkeys.sql first.

begin;

------------------------------------------------------------------------
-- The "wild" status
------------------------------------------------------------------------
alter table public.monkeys drop constraint if exists monkeys_status_check;
alter table public.monkeys
    add constraint monkeys_status_check
        check (status in ('sanctuary', 'wild', 'released', 'deceased', 'escaped', 'missing', 'deleted'));

-- Reading: the Wild ones too, for anyone (as the sanctuary's)
drop policy if exists "Anyone can read sanctuary monkeys, staff all but deleted" on public.monkeys;
drop policy if exists "Anyone can read sanctuary and wild monkeys, staff all but deleted" on public.monkeys;
create policy "Anyone can read sanctuary and wild monkeys, staff all but deleted"
    on public.monkeys for select
    to anon, authenticated
    using (status <> 'deleted' and (status in ('sanctuary', 'wild') or (select public.can_log_maintenance())));

------------------------------------------------------------------------
-- Status changes (as deleted-monkeys.sql): editors may also bring a Wild
-- monkey in, and send them back to Wild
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
-- Wild rescues: each trip in and out
------------------------------------------------------------------------
create table if not exists public.wild_rescues (
    id              bigint generated always as identity primary key,
    monkey_id       bigint not null references public.monkeys (id) on delete cascade,
    arrived_on      date,
    reason          text check (reason in ('injured', 'vasectomy')),
    condition       text check (condition in ('healthy', 'injured', 'sick')),
    details         text check (char_length(details) <= 1000),
    released_on     date,
    release_details text check (char_length(release_details) <= 1000),
    logged_by       uuid references auth.users (id) on delete set null default auth.uid(),
    logged_by_name  text default public.my_name(),
    logged_at       timestamptz not null default now()
);
create index if not exists wild_rescues_monkey_id_idx on public.wild_rescues (monkey_id, arrived_on desc);

alter table public.wild_rescues enable row level security;
-- Staff read them (Monkey Intake, Export Records, Year End); changes only
-- through the functions below
drop policy if exists "Staff can read wild rescues" on public.wild_rescues;
create policy "Staff can read wild rescues"
    on public.wild_rescues for select to authenticated
    using ((select public.can_log_maintenance()));

------------------------------------------------------------------------
-- Bring In (editors): a Wild monkey to Sickbay, and a new trip
--   select public.bring_in_wild(12, '2026-12-01', 'injured', 'injured', 'Bite on the arm');
------------------------------------------------------------------------
create or replace function public.bring_in_wild(target bigint, arrived date, why text, cond text, notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_editor() then
        raise exception 'Only editors can bring a monkey in' using errcode = '42501';
    end if;
    update public.monkeys
    set status = 'sanctuary', status_on = arrived,
        status_details = coalesce(nullif(btrim(notes), ''), 'Brought in'),
        in_sickbay = true, sickbay_since = arrived, sickbay_note = nullif(btrim(notes), '')
    where id = target and status = 'wild';
    if not found then
        raise exception 'They aren''t Wild (already brought in?)' using errcode = 'P0002';
    end if;
    insert into public.wild_rescues (monkey_id, arrived_on, reason, condition, details)
    values (target, arrived, why, cond, nullif(btrim(notes), ''));
end;
$$;
revoke all on function public.bring_in_wild(bigint, date, text, text, text) from public, anon;
grant execute on function public.bring_in_wild(bigint, date, text, text, text) to authenticated;

------------------------------------------------------------------------
-- Back to Wild (editors): the trip closes (one brought in before this
-- file: a trip with just the release)
------------------------------------------------------------------------
create or replace function public.release_wild(target bigint, released date, notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    open_trip bigint;
begin
    if not public.is_editor() then
        raise exception 'Only editors can release a monkey' using errcode = '42501';
    end if;
    update public.monkeys
    set status = 'wild', status_on = released,
        status_details = coalesce(nullif(btrim(notes), ''), 'Back to the troop')
    where id = target and status = 'sanctuary';
    if not found then
        raise exception 'They aren''t at the sanctuary' using errcode = 'P0002';
    end if;
    select id into open_trip from public.wild_rescues
    where monkey_id = target and released_on is null
    order by arrived_on desc nulls last, id desc limit 1;
    if open_trip is null then
        insert into public.wild_rescues (monkey_id, released_on, release_details)
        values (target, released, nullif(btrim(notes), ''));
    else
        update public.wild_rescues
        set released_on = released, release_details = nullif(btrim(notes), '')
        where id = open_trip;
    end if;
end;
$$;
revoke all on function public.release_wild(bigint, date, text) from public, anon;
grant execute on function public.release_wild(bigint, date, text) to authenticated;

------------------------------------------------------------------------
-- Every Bandit at the sanctuary becomes Wild (none are in Sickbay or an
-- introcage now), without a Status record each
------------------------------------------------------------------------
alter table public.monkeys disable trigger user;
update public.monkeys m
set status = 'wild'
from public.troops t
where m.troop_id = t.id and t.name = 'Bandits' and m.status = 'sanctuary'
  and not m.in_sickbay and m.introcage_id is null and m.stay_introcage_id is null;
alter table public.monkeys enable trigger user;

-- Crusty's trip (Monkey Intake 2018-2026.xlsx): in 20 Sep 2026, back 6 Oct
insert into public.wild_rescues (monkey_id, arrived_on, reason, condition, details, released_on, logged_by, logged_by_name)
select m.id, date '2026-09-20', 'injured', 'sick',
       'Infection on the penile shaft. Is receiving treatment for the infection in sickbay',
       date '2026-10-06', null, 'Scanned Records'
from public.monkeys m join public.troops t on t.id = m.troop_id
where t.name = 'Bandits' and lower(btrim(m.name)) = 'crusty'
  and not exists (select 1 from public.wild_rescues w where w.monkey_id = m.id and w.arrived_on = date '2026-09-20');

commit;

-- Check: the Bandits by status (all Wild), and the wild rescues so far
select m.status, count(*) as bandits
from public.monkeys m join public.troops t on t.id = m.troop_id
where t.name = 'Bandits'
group by m.status;

select m.name, w.arrived_on, w.reason, w.condition, w.released_on
from public.wild_rescues w join public.monkeys m on m.id = w.monkey_id
order by w.arrived_on;
