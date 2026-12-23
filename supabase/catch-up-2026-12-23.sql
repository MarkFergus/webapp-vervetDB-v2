-- Catch-up (2026-12-23): four updates that never fully reached the live
-- database, and the fixes from the permissions review.
--   1 Deworming       the staff for each day are saved (day_staff)
--   2 Microchips      editors can add them
--   3 Weekly Report   Weekly Baby Reports, in Baby Care
--   4 Records         changing and deleting them: admins only
--   5 Bandits         Move to Sickbay works with long Details (the Sickbay
--                     note keeps the first 200 characters; the rescue and
--                     the Status record keep them all)
--   6 Logged by       always the name of whoever's signed in, and it can't be
--                     changed afterwards
--   7 Visitors        no Maintenance, milk totals or weights without an
--                     account
-- Use this instead of running deworming-day-staff.sql, microchips-editors.sql,
-- report-options.sql or monkey-records-admin.sql again.
-- All of it goes in, or (if anything fails) none of it. Safe to run more than
-- once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- The result should be 7 rows, each saying "ready".

begin;

------------------------------------------------------------------------
-- 1 Deworming: the staff for each day (deworming-day-staff.sql)
------------------------------------------------------------------------
alter table public.deworming_sheets
    add column if not exists day_staff jsonb not null default '{}';
alter table public.deworming_sheets drop constraint if exists deworming_sheets_day_staff_check;
alter table public.deworming_sheets
    add constraint deworming_sheets_day_staff_check
        check (jsonb_typeof(day_staff) = 'object' and char_length(day_staff::text) <= 1000);

create or replace function public.save_deworming_results(sheet bigint, results jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    stage text;
    submitting boolean := coalesce((results ->> 'submit')::boolean, false);
    done smallint[] := array(select jsonb_array_elements_text(coalesce(results -> 'days_done', '[]'))::smallint);
begin
    perform private.check_deworming_results(sheet);
    select s.status into stage from public.deworming_sheets s where s.id = sheet for update;

    update public.deworming_lines l
    set day_4 = case when x ? 'day_4' and x -> 'day_4' <> 'null'::jsonb then (x ->> 'day_4')::boolean end
    from jsonb_array_elements(coalesce(results -> 'day_4', '[]')) x
    where l.sheet_id = sheet and l.id = (x ->> 'line_id')::bigint;

    if submitting and cardinality(array(select jsonb_array_elements_text(coalesce(results -> 'photos', '[]')))) = 0 then
        raise exception 'Please upload a photo of the deworming sheet before submitting.' using errcode = 'P0001';
    end if;
    if submitting and not (array[1, 2, 3]::smallint[] <@ done) then
        raise exception 'Please complete Day 1, 2 and 3 before submitting.' using errcode = 'P0001';
    end if;
    if submitting and not (4::smallint = any (done))
            and exists (select 1 from public.deworming_lines l where l.sheet_id = sheet and l.day_4) then
        raise exception 'Please complete Day 4 before submitting.' using errcode = 'P0001';
    end if;

    update public.deworming_sheets s set
        started_on = (results ->> 'started_on')::date,
        staff_names = nullif(btrim(left(btrim(results ->> 'staff_names'), 120)), ''),
        day_staff = case when jsonb_typeof(results -> 'day_staff') = 'object' then results -> 'day_staff' else s.day_staff end,
        day_notes = coalesce(results -> 'day_notes', '{}'),
        photos = array(select jsonb_array_elements_text(coalesce(results -> 'photos', '[]'))),
        days_done = done,
        status = case when submitting then 'submitted' else s.status end,
        submitted_by = case when submitting then auth.uid() else s.submitted_by end,
        submitted_by_name = case when submitting then public.my_name() else s.submitted_by_name end,
        submitted_at = case when submitting then now() else s.submitted_at end,
        return_note = case when submitting then null else s.return_note end
    where s.id = sheet;

    delete from public.deworming_doses d
    using public.deworming_lines l
    where l.id = d.line_id and l.sheet_id = sheet;

    insert into public.deworming_doses (line_id, day, result, food, note, medication, dose)
    select (x ->> 'line_id')::bigint, (x ->> 'day')::smallint, nullif(x ->> 'result', ''),
           nullif(btrim(x ->> 'food'), ''), nullif(btrim(x ->> 'note'), ''),
           nullif(btrim(x ->> 'medication'), ''), nullif(btrim(x ->> 'dose'), '')
    from jsonb_array_elements(coalesce(results -> 'doses', '[]')) x
    -- (only this sheet's monkeys)
    where (x ->> 'line_id')::bigint in (select l.id from public.deworming_lines l where l.sheet_id = sheet);

    return case when submitting then 'submitted' else stage end;
end;
$$;

revoke all on function public.save_deworming_results(bigint, jsonb) from public, anon;
grant execute on function public.save_deworming_results(bigint, jsonb) to authenticated;

------------------------------------------------------------------------
-- 2 Microchips: editors can add them (microchips-editors.sql)
------------------------------------------------------------------------
drop policy if exists "Editors can add microchips" on public.monkey_records;
create policy "Editors can add microchips"
    on public.monkey_records for insert to authenticated
    with check (
        (select public.is_editor())
        and not (select public.is_limited())
        and section = 'medical'
        and category = 'microchip'
        and logged_by = (select auth.uid())
    );

------------------------------------------------------------------------
-- 3 Weekly Report: Weekly Baby Reports (report-options.sql)
------------------------------------------------------------------------
-- Weekly Baby Reports (Baby Care): the reports for the Monday-to-Sunday week
-- that starts within these 7 days, by baby: "Muse · Sam", the report under
-- it ("Not recorded" when left blank)
create or replace function private.wr_baby_reports(week_from date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object('title', 'Weekly Baby Reports', 'lines', coalesce((
        select jsonb_agg(private.wr_line(m.name || private.wr_by(r.logged_by_name),
                                         case when r.report is null then array['Not recorded'] else private.wr_details(r.report) end)
                         order by m.name)
        from public.baby_weekly_reports r
        join public.monkeys m on m.id = r.monkey_id
        where r.week_start between week_from and week_from + 6
    ), '[]'))
$$;

-- A report with Weekly Baby Reports added to the end of its Baby Care (if
-- it has Baby Care)
create or replace function private.wr_with_baby_reports(view jsonb, week_from date)
returns jsonb
language sql
stable
set search_path = ''
as $$
    select jsonb_set(view, '{sections}', coalesce((
        select jsonb_agg(case when s ->> 'id' = 'baby_care'
                              then jsonb_set(s, '{groups}', (s -> 'groups') || jsonb_build_array(private.wr_baby_reports(week_from)))
                              else s end
                         order by si)
        from jsonb_array_elements(view -> 'sections') with ordinality as ss (s, si)
    ), '[]'))
$$;

-- The website's report (Past Reports' View): as weekly-report-email.sql's,
-- with Weekly Baby Reports
create or replace function public.weekly_report(week_from date, sections text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Weekly Reports are for admins only' using errcode = '42501';
    end if;
    return private.wr_with_baby_reports(private.weekly_report_view(week_from, sections), week_from);
end;
$$;

revoke all on function public.weekly_report(date, text[]) from public, anon;
grant execute on function public.weekly_report(date, text[]) to authenticated;

-- Sends one person a week's report, with Weekly Baby Reports, less the
-- groups they've left out (via
-- Resend: see the daily summary's key in change-history.sql) → their email
-- address. (As weekly-report-email.sql's, with the trim.)
create or replace function private.send_weekly_report(person uuid, week_from date, sections text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    address text := (select email from auth.users where id = person);
    hidden text[] := (select hidden_groups from public.weekly_report_settings where user_id = person);
    email jsonb := private.weekly_report_email(private.wr_trim(
        private.wr_with_baby_reports(private.weekly_report_view(week_from, sections), week_from), hidden));
    api_key text;
begin
    if address is null then
        raise exception 'No email address for that account';
    end if;
    select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key';
    if api_key is null then
        raise exception 'No Resend API key saved yet: see the set-up steps at the bottom of change-history.sql';
    end if;
    perform net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json'),
        body := jsonb_build_object(
            'from', 'vervetDB Reports <reports@vervetdb.com>',
            'to', jsonb_build_array(address),
            'subject', email ->> 'subject',
            'html', email ->> 'html',
            'text', email ->> 'text'
        )
    );
    return address;
end;
$$;

revoke all on function private.wr_trim(jsonb, text[]), private.wr_baby_reports(date),
    private.wr_with_baby_reports(jsonb, date), private.send_weekly_report(uuid, date, text[])
    from public, anon, authenticated;

------------------------------------------------------------------------
-- 4 Records: admins change and delete them (monkey-records-admin.sql)
------------------------------------------------------------------------
-- (every older rule for changing or deleting them goes, whatever its name;
-- the Limited accounts' ones stay)
do $$
declare
    old text;
begin
    for old in
        select policyname from pg_policies
        where schemaname = 'public' and tablename = 'monkey_records'
            and cmd in ('UPDATE', 'DELETE') and permissive = 'PERMISSIVE'
    loop
        execute format('drop policy %I on public.monkey_records', old);
    end loop;
end;
$$;
create policy "Admins change records"
    on public.monkey_records for update to authenticated
    using ((select public.is_admin()))
    with check ((select public.is_admin()));
create policy "Admins delete records"
    on public.monkey_records for delete to authenticated
    using ((select public.is_admin()));

------------------------------------------------------------------------
-- 5 Bandits: Move to Sickbay with long Details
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
        in_sickbay = true, sickbay_since = arrived,
        -- (the note's own limit)
        sickbay_note = nullif(btrim(left(btrim(notes), 200)), '')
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
-- 6 Logged by: the name of whoever's signed in
------------------------------------------------------------------------
-- Only for what the website sends itself: what the database adds (a move's
-- record, a sighting from an injury…) keeps the name it's given.
create or replace function private.keep_logged_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if current_user <> 'authenticated' then
        return new;
    end if;
    if tg_op = 'INSERT' then
        new.logged_by_name := public.my_name();
    else
        new.logged_by := old.logged_by;
        new.logged_by_name := old.logged_by_name;
    end if;
    return new;
end;
$$;
revoke all on function private.keep_logged_by() from public;

do $$
declare
    t text;
begin
    foreach t in array array[
        'injuries', 'injury_updates', 'integration_reports', 'integrations', 'maintenance', 'milk_totals', 'monkey_conditions',
        'monkey_records', 'monkey_sightings', 'vasectomies', 'vet_visits', 'weights'
    ] loop
        execute format('drop trigger if exists %I on public.%I', t || '_keep_logged_by', t);
        execute format('create trigger %I before insert or update on public.%I for each row execute function private.keep_logged_by()',
                       t || '_keep_logged_by', t);
    end loop;
end;
$$;

------------------------------------------------------------------------
-- 7 Visitors: no Maintenance, milk totals or weights
------------------------------------------------------------------------
drop policy if exists "Anyone can read maintenance" on public.maintenance;
drop policy if exists "Staff can read maintenance" on public.maintenance;
create policy "Staff can read maintenance"
    on public.maintenance for select to authenticated using ((select public.can_log_maintenance()));

drop policy if exists "Anyone can read milk totals" on public.milk_totals;
drop policy if exists "Staff can read milk totals" on public.milk_totals;
create policy "Staff can read milk totals"
    on public.milk_totals for select to authenticated using ((select public.can_log_maintenance()));

drop policy if exists "Anyone can read weights" on public.weights;
drop policy if exists "Staff can read weights" on public.weights;
create policy "Staff can read weights"
    on public.weights for select to authenticated using ((select public.can_log_maintenance()));

commit;

-- Check: 7 rows, each "ready"
with p as (
    select tablename, cmd, policyname, permissive, roles from pg_policies where schemaname = 'public'
), f as (
    select n.nspname || '.' || p.proname as name, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
)
select part, case when ok then 'ready' else 'NOT READY' end as result
from (values
    ('1 Deworming day staff', exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'deworming_sheets' and column_name = 'day_staff'
    ) and exists (select 1 from f where name = 'public.save_deworming_results' and prosrc like '%day_staff%')),
    ('2 Microchips', exists (select 1 from p where tablename = 'monkey_records' and policyname = 'Editors can add microchips')),
    ('3 Weekly Baby Reports',
        (select count(*) = 2 from f where name in ('public.weekly_report', 'private.send_weekly_report') and prosrc like '%wr_with_baby_reports%')),
    ('4 Records: admins only', (
        select array_agg(policyname::text order by policyname) = array['Admins change records', 'Admins delete records']
        from p where tablename = 'monkey_records' and cmd in ('UPDATE', 'DELETE') and permissive = 'PERMISSIVE')),
    ('5 Move to Sickbay', exists (select 1 from f where name = 'public.bring_in_wild' and prosrc like '%200%')),
    ('6 Logged by', (select count(*) = 12 from pg_trigger where tgname like '%\_keep\_logged\_by' and tgenabled = 'O')),
    ('7 Visitors', not exists (
        select 1 from p where tablename in ('maintenance', 'milk_totals', 'weights') and ('anon' = any (roles) or 'public' = any (roles))))
) as checks (part, ok)
order by part;
