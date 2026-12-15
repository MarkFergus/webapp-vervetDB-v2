-- Additional Sign Information for introcages (2026-12-15): extra text printed
-- on an introcage's sign after the monkeys' bios, e.g. "Used for foster-mum
-- integrations". Written in the introcage's Edit (admins, like its other
-- details: the existing "Admins can change enclosures" rule covers it).
--   sign_info   up to 500 characters ('': none); introcages only
-- Changes to it are named in the Changelog and the summary email too.
-- Safe to run before or after the app update, and more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)

begin;

alter table public.enclosures
    add column if not exists sign_info text not null default '';

alter table public.enclosures drop constraint if exists enclosures_sign_info_check;
alter table public.enclosures
    add constraint enclosures_sign_info_check
    check (char_length(sign_info) <= 500 and (type = 'introcage' or sign_info = ''));

-- The history's words (as enclosure-types.sql's, with the new detail)
create or replace function private.enclosure_change_lines(old_row jsonb, new_row jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
    is_introcage boolean := coalesce(new_row, old_row) ->> 'type' in ('introcage', 'area');
    fields text[] := array['name', 'section', 'description', 'features', 'size', 'established',
                           'troop_door', 'plate_slot', 'sleeping_perches', 'sign_info'];
    -- (the website calls an introcage's or area's description "Description", an
    -- enclosure's "About")
    labels text[] := array['Name', 'Section', case when is_introcage then 'Description' else 'About' end,
                           'Features', 'Size', 'Established',
                           'Troop Door', 'Plate Slot', 'Sleeping Perches', 'Additional Sign Information'];
    lines text[] := '{}';
    before_text text;
    after_text text;
    before_photos text[] := array(select jsonb_array_elements_text(coalesce(old_row -> 'photos', '[]')));
    after_photos text[] := array(select jsonb_array_elements_text(coalesce(new_row -> 'photos', '[]')));
    added int;
    removed int;
begin
    for i in 1 .. array_length(fields, 1) loop
        before_text := private.enclosure_field_text(old_row, fields[i]);
        after_text := private.enclosure_field_text(new_row, fields[i]);
        if old_row is null or new_row is null then
            -- Added or deleted: list what's filled in (the name is in the heading)
            if fields[i] <> 'name' and coalesce(after_text, before_text, '') <> '' then
                lines := lines || (labels[i] || ': ' || private.shown(coalesce(after_text, before_text)));
            end if;
        elsif before_text is distinct from after_text then
            lines := lines || (labels[i] || ': ' || private.shown(before_text) || ' → ' || private.shown(after_text));
        end if;
    end loop;

    if old_row is null or new_row is null then
        if cardinality(before_photos) + cardinality(after_photos) > 0 then
            lines := lines || ('Photos: ' || (cardinality(before_photos) + cardinality(after_photos)));
        end if;
    else
        added := (select count(*) from unnest(after_photos) p where p <> all (before_photos));
        removed := (select count(*) from unnest(before_photos) p where p <> all (after_photos));
        if added > 0 or removed > 0 then
            lines := lines || ('Photos: ' || concat_ws(', ',
                case when added > 0 then added || ' added' end,
                case when removed > 0 then removed || ' removed' end));
        elsif before_photos <> after_photos then
            lines := lines || 'Photos: reordered (new main photo)'::text;
        end if;
    end if;

    return lines;
end;
$$;

commit;

-- Check: should say "ready"
select case when exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'enclosures' and column_name = 'sign_info'
) then 'ready' else 'not updated' end as sign_info;
