-- Deworming's Approve: a monkey who took no dose at all gets no Medical
-- record (2026-12-12). The app sends records only for the monkeys who took
-- a full or part dose; the others keep no record text ("Not taken: no
-- record added" on the sheet). Otherwise the same as
-- deworming-approve-wording.sql's. Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Run it BEFORE the app update goes live.

create or replace function public.approve_deworming_sheet(sheet bigint, records jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    s public.deworming_sheets;
    added integer;
begin
    if not public.is_admin() then
        raise exception 'Only admins can approve deworming' using errcode = '42501';
    end if;
    select * into s from public.deworming_sheets where id = sheet for update;
    if not found then
        raise exception 'That deworming sheet no longer exists.' using errcode = 'P0001';
    end if;
    if s.status <> 'submitted' then
        raise exception 'Only a submitted sheet can be approved.' using errcode = 'P0001';
    end if;
    -- every record sent needs its words (a monkey left out: took no dose)
    if exists (select 1 from jsonb_array_elements(records) r where nullif(btrim(r ->> 'text'), '') is null) then
        raise exception 'Every monkey who took a dose needs their record before approving.' using errcode = 'P0001';
    end if;

    update public.deworming_lines l
    set record_text = (select btrim(r ->> 'text') from jsonb_array_elements(records) r
                       where (r ->> 'line_id')::bigint = l.id limit 1)
    where l.sheet_id = sheet;

    insert into public.monkey_records (monkey_id, section, record_date, category, details, logged_by, logged_by_name)
    select l.monkey_id, 'medical', coalesce(s.started_on, s.start_date), 'deworming', l.record_text, auth.uid(), public.my_name()
    from public.deworming_lines l
    where l.sheet_id = sheet and l.record_text is not null;
    get diagnostics added = row_count;

    update public.deworming_sheets set
        status = 'approved', approved_by = auth.uid(), approved_by_name = public.my_name(), approved_at = now()
    where id = sheet;
    return added;
end;
$$;

-- Check: should say ready
select 'ready' as skip_not_taken;

-- Look only (changes nothing): "not taken" deworming records already added
-- from sheets approved in the app. Supabase shows this list as the result:
-- "No rows returned" means there are none.
select r.id, m.name, r.record_date, r.details, r.logged_by_name
from public.monkey_records r
join public.monkeys m on m.id = r.monkey_id
where r.category = 'deworming' and r.details ~ ', not taken$'
order by r.record_date, m.name;
