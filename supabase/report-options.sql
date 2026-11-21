-- Report options (2026-11-21): what's in each admin's report emails.
--   Weekly Reports   each section's groups can be left out too (hidden_groups,
--                    e.g. 'monitoring/Camelot: Not Seen'). Camelot's not-seen
--                    list is left out for everyone unless they tick it.
--                    Baby Care gains Weekly Baby Reports: that week's
--                    report on each baby (baby-weekly-reports.sql).
--   Morning Brief    each admin's own now, like the weekly report: on or off
--                    (off to start with), the sections and groups in it.
--                    Once on: everything but Camelot: Must See. Every day at
--                    06:50, to their own sign-in email.
--   morning_briefs_due()       the function asks: who's due one now, with
--                              their settings (06:50 on, or Email Me)
--   send_morning_brief_to()    the function hands over one person's brief,
--                              and it's sent (once a day each)
--   email_morning_brief()      Email Me: yours, now (once a minute at most)
-- (The old single brief, to one address, is no longer asked for once the
-- function's updated: npm run brief:deploy.)
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Needs weekly-report-meds-sickbay.sql, baby-weekly-reports.sql and
-- morning-brief.sql first. Then
-- deploy the function: npm run brief:deploy

begin;

------------------------------------------------------------------------
-- Weekly Reports: groups left out
------------------------------------------------------------------------
alter table public.weekly_report_settings
    add column if not exists hidden_groups text[] not null default array['monitoring/Camelot: Not Seen'];
grant insert (hidden_groups), update (hidden_groups) on public.weekly_report_settings to authenticated;

-- A report (weekly_report_view's) less the groups hidden ('<section id>/<group title>')
create or replace function private.wr_trim(view jsonb, hidden text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
    select jsonb_set(view, '{sections}', coalesce((
        select jsonb_agg(jsonb_set(s, '{groups}', coalesce((
            select jsonb_agg(g order by gi)
            from jsonb_array_elements(s -> 'groups') with ordinality as gg (g, gi)
            where not ((s ->> 'id') || '/' || (g ->> 'title')) = any (coalesce(hidden, '{}'))
        ), '[]')) order by si)
        from jsonb_array_elements(view -> 'sections') with ordinality as ss (s, si)
    ), '[]'))
$$;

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
-- Morning Brief: each admin's own settings
------------------------------------------------------------------------
create table if not exists public.morning_brief_settings (
    user_id            uuid primary key references auth.users (id) on delete cascade default auth.uid(),
    enabled            boolean not null default false,
    sections           text[] not null
                       default array['to_do', 'monitoring', 'medical', 'baby_care', 'deworming', 'maintenance', 'good_to_know']
                       check (sections <@ array['to_do', 'monitoring', 'medical', 'baby_care', 'deworming', 'maintenance', 'good_to_know']),
    hidden_groups      text[] not null default array['monitoring/camelot'],
    last_sent_on       date,
    test_requested_at  timestamptz,
    updated_at         timestamptz not null default now()
);

alter table public.morning_brief_settings enable row level security;

drop policy if exists "Admins read their own morning brief settings" on public.morning_brief_settings;
create policy "Admins read their own morning brief settings"
    on public.morning_brief_settings for select to authenticated
    using ((select public.is_admin()) and user_id = (select auth.uid()));

drop policy if exists "Admins add their own morning brief settings" on public.morning_brief_settings;
create policy "Admins add their own morning brief settings"
    on public.morning_brief_settings for insert to authenticated
    with check ((select public.is_admin()) and user_id = (select auth.uid()));

drop policy if exists "Admins change their own morning brief settings" on public.morning_brief_settings;
create policy "Admins change their own morning brief settings"
    on public.morning_brief_settings for update to authenticated
    using ((select public.is_admin()) and user_id = (select auth.uid()))
    with check ((select public.is_admin()) and user_id = (select auth.uid()));

revoke all on public.morning_brief_settings from anon, authenticated;
grant select on public.morning_brief_settings to authenticated;
grant insert (user_id, enabled, sections, hidden_groups),
      update (enabled, sections, hidden_groups)
    on public.morning_brief_settings to authenticated;

-- (updated_at: stamped on every change, as the weekly settings')
drop trigger if exists morning_brief_settings_stamp on public.morning_brief_settings;
create trigger morning_brief_settings_stamp
    before update on public.morning_brief_settings
    for each row execute function private.stamp_weekly_report_settings();

------------------------------------------------------------------------
-- Who's due one now → [{ person, kind ('test' or 'daily'), sections, hidden }]
-- Email Me first (asked for in the last 2 minutes); then, from 06:50 to
-- 08:00, each admin with theirs on and not sent one today
------------------------------------------------------------------------
create or replace function public.morning_briefs_due()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object(
        'person', s.user_id,
        'kind', case when s.test_requested_at > now() - interval '2 minutes' then 'test' else 'daily' end,
        'sections', to_jsonb(s.sections),
        'hidden', to_jsonb(s.hidden_groups)
    )), '[]')
    from public.morning_brief_settings s
    join public.editors e on e.user_id = s.user_id and e.role = 'admin'
    where s.test_requested_at > now() - interval '2 minutes'
       or (s.enabled
           and cardinality(s.sections) > 0
           and (now() at time zone 'Africa/Johannesburg')::time between time '06:50' and time '08:00'
           and s.last_sent_on is distinct from (now() at time zone 'Africa/Johannesburg')::date)
$$;

------------------------------------------------------------------------
-- Send one person's → whether it was sent
------------------------------------------------------------------------
create or replace function public.send_morning_brief_to(person uuid, brief_kind text, subject text, html text, body_text text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    today date := (now() at time zone 'Africa/Johannesburg')::date;
    s public.morning_brief_settings;
    address text := (select email from auth.users where id = person);
    api_key text;
begin
    select * into s from public.morning_brief_settings where user_id = person for update;
    if not found or address is null then
        return false;
    end if;
    if brief_kind = 'test' then
        if s.test_requested_at is null or s.test_requested_at <= now() - interval '2 minutes' then
            return false;
        end if;
        update public.morning_brief_settings set test_requested_at = null where user_id = person;
    elsif brief_kind = 'daily' then
        if not s.enabled or s.last_sent_on is not distinct from today then
            return false;
        end if;
        update public.morning_brief_settings set last_sent_on = today where user_id = person;
    else
        return false;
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
            'subject', subject,
            'html', html,
            'text', body_text
        )
    );
    return true;
end;
$$;

------------------------------------------------------------------------
-- Email Me (the page): yours, with your saved settings; once a minute at most
------------------------------------------------------------------------
create or replace function public.email_morning_brief()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := auth.uid();
begin
    if not public.is_admin() then
        raise exception 'The Morning Brief is for admins only' using errcode = '42501';
    end if;
    insert into public.morning_brief_settings (user_id) values (me) on conflict (user_id) do nothing;
    if exists (select 1 from public.morning_brief_settings
               where user_id = me and test_requested_at > now() - interval '1 minute') then
        raise exception 'Please wait a minute before emailing another brief.' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.morning_brief_settings where user_id = me and cardinality(sections) = 0) then
        raise exception 'Please tick at least one section first.' using errcode = 'P0001';
    end if;
    update public.morning_brief_settings set test_requested_at = now() where user_id = me;
    perform private.ask_morning_brief();
end;
$$;

revoke all on function public.morning_briefs_due(), public.send_morning_brief_to(uuid, text, text, text, text),
    public.email_morning_brief() from public, anon, authenticated;
grant execute on function public.morning_briefs_due(), public.send_morning_brief_to(uuid, text, text, text, text) to service_role;
grant execute on function public.email_morning_brief() to authenticated;

commit;

-- Check: should say ready
select case when exists (select 1 from information_schema.columns
                         where table_schema = 'public' and table_name = 'weekly_report_settings' and column_name = 'hidden_groups')
             and to_regclass('public.morning_brief_settings') is not null
    then 'ready' else 'not updated' end as report_options;
