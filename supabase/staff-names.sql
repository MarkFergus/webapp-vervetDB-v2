-- Names from the app: admins can set anyone's full name in Admin Dashboard →
-- Staff Access (until now only here, with set-name.sql). Add Staff (the
-- add-staff function) uses it too.
-- A new name is used from then on; past records keep the name they were made
-- with (set-name.sql also changes someone's past maintenance entries).
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Safe to run twice. Needs names.sql and admin-dashboard.sql (both run).

begin;

create or replace function public.set_staff_name(target uuid, new_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    -- (no spaces at the ends, or two together)
    clean text := btrim(regexp_replace(coalesce(new_name, ''), '\s+', ' ', 'g'));
begin
    if not public.is_admin() then
        raise exception 'Only admins can change names' using errcode = '42501';
    end if;
    if length(clean) not between 1 and 80 then
        raise exception 'A name needs 1 to 80 characters' using errcode = '22023';
    end if;
    if not exists (select 1 from auth.users where id = target) then
        raise exception 'No such account' using errcode = '22023';
    end if;
    insert into public.profiles (user_id, full_name) values (target, clean)
    on conflict (user_id) do update set full_name = excluded.full_name, updated_at = now()
        where profiles.full_name <> excluded.full_name;
end;
$$;

-- Signed-in accounts only (and it checks for an admin itself)
revoke all on function public.set_staff_name(uuid, text) from public, anon;
grant execute on function public.set_staff_name(uuid, text) to authenticated;

commit;

-- Check: "ready"
select case when has_function_privilege('authenticated', 'public.set_staff_name(uuid, text)', 'execute')
        and not has_function_privilege('anon', 'public.set_staff_name(uuid, text)', 'execute')
    then 'ready' else 'NOT ready' end as staff_names;
