-- Vet Visits: a Vasectomy visit can be added without its Vasectomy record
-- (2026-12-17), for when it didn't go ahead or wasn't needed (e.g. already
-- vasectomised). The New Vet Visit forms' "Also add a Vasectomy record"
-- tick (on to start with) sends add_vasectomy; ticked, it's as before.
-- Otherwise the same as meds-edit.sql's.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)

begin;

alter table public.vet_visits add column if not exists add_vasectomy boolean not null default true;
grant insert (add_vasectomy) on public.vet_visits to authenticated;

create or replace function private.vet_visit_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    rid bigint;
    vas public.vasectomies;
begin
    if tg_op = 'INSERT' then
        insert into public.monkey_records
            (monkey_id, section, record_date, category, details, logged_by, logged_by_name)
        values
            (new.monkey_id, 'medical', new.visit_date, 'vet_visit', private.vet_visit_words(new),
             new.logged_by, new.logged_by_name)
        returning id into rid;
        update public.vet_visits set record_id = rid where id = new.id;
        -- A vasectomy at the vet: the vasectomy too (unless it's already
        -- there: added from Vasectomies, which added this visit)
        if new.reason = 'vasectomy' and new.add_vasectomy and not exists (
            select 1 from public.vasectomies
            where monkey_id = new.monkey_id and done_on = new.visit_date
        ) then
            insert into public.vasectomies
                (monkey_id, done_on, vet, vet_other, vet_visit_id, logged_by, logged_by_name)
            values
                (new.monkey_id, new.visit_date, new.practice, new.practice_other, new.id,
                 new.logged_by, new.logged_by_name);
        end if;
    elsif tg_op = 'UPDATE' then
        update public.monkey_records
        set record_date = new.visit_date, details = private.vet_visit_words(new)
        where id = new.record_id;
        select * into vas from public.vasectomies where vet_visit_id = new.id limit 1;
        if vas.id is not null then
            if new.reason <> 'vasectomy' then
                -- (not a vasectomy after all: its record goes with it)
                delete from public.vasectomies where id = vas.id;
            else
                -- (only if it's different: so the two don't keep
                -- changing each other)
                update public.vasectomies
                set done_on = new.visit_date, vet = new.practice, vet_other = new.practice_other
                where id = vas.id
                  and (done_on, vet, coalesce(vet_other, ''))
                      is distinct from (new.visit_date, new.practice, coalesce(new.practice_other, ''));
            end if;
        elsif new.reason = 'vasectomy' and old.reason <> 'vasectomy' and new.add_vasectomy and not exists (
            select 1 from public.vasectomies
            where monkey_id = new.monkey_id and done_on = new.visit_date
        ) then
            insert into public.vasectomies
                (monkey_id, done_on, vet, vet_other, vet_visit_id, logged_by, logged_by_name)
            values
                (new.monkey_id, new.visit_date, new.practice, new.practice_other, new.id,
                 coalesce(auth.uid(), new.logged_by), coalesce(public.my_name(), new.logged_by_name));
        end if;
    else
        delete from public.monkey_records where id = old.record_id;
    end if;
    return null;
end;
$$;

commit;

-- Check: should say ready
select 'ready' as no_vasectomy
from information_schema.columns
where table_schema = 'public' and table_name = 'vet_visits' and column_name = 'add_vasectomy';
