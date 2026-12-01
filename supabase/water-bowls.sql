-- Each troop enclosure's water bowls, by size (shown in the enclosure's
-- About; admins change them in its Edit), e.g. Goliath: 6 small, 3 large
--   water_bowls_small, water_bowls_large   how many (0: none; both 0: not entered)
-- Enclosures can already only be changed by admins, so nothing else is needed.
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)

begin;

alter table public.enclosures
    add column if not exists water_bowls_small smallint not null default 0,
    add column if not exists water_bowls_large smallint not null default 0;

alter table public.enclosures drop constraint if exists enclosures_water_bowls_check;
alter table public.enclosures
    add constraint enclosures_water_bowls_check check (
        water_bowls_small between 0 and 200 and water_bowls_large between 0 and 200
    );

-- The troops' counts (30 Nov 2026)
update public.enclosures e
set water_bowls_small = v.small, water_bowls_large = v.large
from (values
    ('Goliath', 6, 3),
    ('D&D', 6, 2),
    ('Gismo', 4, 2),
    ('Royal', 5, 2),
    ('Camelot', 7, 2),
    ('Engeltjie', 5, 2),
    ('Lankora', 4, 1),
    ('Koko', 6, 2),
    ('Global', 4, 3),
    ('James', 4, 2),
    ('Skrow', 6, 3),
    ('Jalamango', 3, 1),
    ('Robert', 5, 3),
    ('Skunkey', 6, 3),
    ('H&B', 5, 3)
) as v (name, small, large)
where e.name = v.name and e.type = 'troop';

commit;

-- Check: the 15 troops with their water bowls (any troop missing here wasn't
-- matched by name)
select name, water_bowls_small as small, water_bowls_large as large
from public.enclosures
where type = 'troop'
order by name;
