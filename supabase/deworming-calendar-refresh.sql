-- Deworming Schedule: Refresh Now works again (2026-12-17). It always said
-- "Couldn't save right now": the website's connection to the database refuses
-- a delete that has no "where", and the fetch cleared the old events with one.
-- (The hourly fetch runs inside the database, so it was never affected.)
-- Otherwise the same as deworming-calendar.sql's.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)

create or replace function private.sync_deworming_calendar()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    link text;
    next_link text;
    reply extensions.http_response;
    found_events integer;
begin
    select decrypted_secret into link from vault.decrypted_secrets where name = 'deworming_calendar_url';
    if link is null then
        insert into public.deworming_calendar_sync (id, synced_at, ok, message, events)
        values (true, now(), false, 'No calendar link saved yet: see the set-up steps in deworming-calendar.sql', null)
        on conflict (id) do update set synced_at = excluded.synced_at, ok = false, message = excluded.message;
        return 'No calendar link saved yet';
    end if;

    -- (a webcal:// link is the same calendar over https)
    link := regexp_replace(btrim(link), '^webcal://', 'https://', 'i');
    begin
        perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '30');
        -- (Outlook can send it on to another address: followed, up to 4 times)
        for hop in 1..5 loop
            reply := extensions.http_get(link);
            exit when reply.status not in (301, 302, 303, 307, 308);
            select h.value into next_link from unnest(reply.headers) h where lower(h.field) = 'location' limit 1;
            exit when next_link is null;
            link := next_link;
        end loop;
    exception when others then
        insert into public.deworming_calendar_sync (id, synced_at, ok, message, events)
        values (true, now(), false, 'Couldn''t reach the calendar: ' || sqlerrm, null)
        on conflict (id) do update set synced_at = excluded.synced_at, ok = false, message = excluded.message;
        return 'Couldn''t reach the calendar';
    end;
    if reply.status <> 200 or reply.content not like '%BEGIN:VCALENDAR%' then
        insert into public.deworming_calendar_sync (id, synced_at, ok, message, events)
        values (true, now(), false, 'The calendar link didn''t give a calendar (status ' || reply.status
                || coalesce(', ' || reply.content_type, '')
                || case when reply.content ilike '%<html%' then ': a web page, is it the HTML link instead of the ICS one?' else '' end
                || ')', null)
        on conflict (id) do update set synced_at = excluded.synced_at, ok = false, message = excluded.message;
        return 'Not a calendar';
    end if;

    -- (the events kept: the next 6 months, and the last 4 for what's
    -- overdue and when each group's next one is due)
    -- (with a "where": the website's connection refuses a delete without one)
    delete from public.deworming_calendar where true;
    insert into public.deworming_calendar (uid, title, starts_on)
    select distinct on (e.uid, e.starts_on) e.uid, left(e.title, 200), e.starts_on
    from private.deworming_events(reply.content) e
    where e.starts_on between current_date - 125 and current_date + 183;
    get diagnostics found_events = row_count;

    insert into public.deworming_calendar_sync (id, synced_at, ok, message, events)
    values (true, now(), true, null, found_events)
    on conflict (id) do update set synced_at = excluded.synced_at, ok = true, message = null, events = excluded.events;
    return found_events || ' deworming events';
end;
$$;

revoke all on function private.sync_deworming_calendar() from public, anon, authenticated;

-- Check: should say fixed
select 'fixed' as refresh_now
where pg_get_functiondef('private.sync_deworming_calendar()'::regprocedure) like '%deworming_calendar where true%';
