-- Species: Bush Baby split into Lesser Bushbaby and Greater Bushbaby
-- (2026-12-17), as they're different species. Each monkey who was
-- "Bush Baby" is set to one or the other below; the app shows the old
-- "Bush Baby" until then, and no longer offers it.
-- Safe to run more than once.
--
-- The only one so far: Rescue 231026 (a Greater Bushbaby).
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)

begin;

alter table public.monkeys drop constraint if exists monkeys_species_check;
alter table public.monkeys
    add constraint monkeys_species_check
        check (species in ('vervet', 'samango', 'lesser_bushbaby', 'greater_bushbaby', 'bush_baby'));

update public.monkeys set species = 'greater_bushbaby'
where species = 'bush_baby' and name = 'Rescue 231026';

commit;

-- Check: Rescue 231026, greater_bushbaby (none should still say bush_baby)
select name, status, species from public.monkeys
where species in ('lesser_bushbaby', 'greater_bushbaby', 'bush_baby')
order by species, name;
