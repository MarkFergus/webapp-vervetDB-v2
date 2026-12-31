-- Quick Actions → "Correction (wrong place chosen)": a monkey was moved to
-- the wrong introcage, or to Sickbay instead of an introcage (or the other
-- way round). Changes where the monkey is for now AND the Movement record of
-- that move, together, so no extra move is recorded. Editors and admins.
--   - The record keeps who logged it. Its date and reason only change if they
--     were changed in the form.
--   - Record already put right by hand: only the monkey's location changes.
--   - Record deleted, or not found: nothing changes, and the app says so.
-- Staff Activity still shows who made the correction.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- Safe to run twice. The last line shows "ready".

begin;

------------------------------------------------------------------------
-- The Movement record each move adds (as in movement-places.sql), now
-- leaving corrections alone
------------------------------------------------------------------------
create or replace function private.record_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    -- where it is (Sickbay, the introcage it's staying in, or home)...
    was     text := private.place_text(old.in_sickbay, old.stay_introcage_id, old.introcage_id, old.troop_id);
    is_at   text := private.place_text(new.in_sickbay, new.stay_introcage_id, new.introcage_id, new.troop_id);
    -- ...and its home
    home_was text := private.place_text(false, null, old.introcage_id, old.troop_id);
    home_is  text := private.place_text(false, null, new.introcage_id, new.troop_id);
    words   text;
    kind    text;
    came_from text;
    went_to text;
begin
    if new.status is distinct from old.status then
        -- (a status change: its Status record says it all)
        null;
    elsif coalesce(current_setting('vervetdb.correcting', true), '') = 'on' then
        -- (a correction: correct_place changes the move's own record)
        null;
    elsif was is distinct from is_at then
        words := 'Moved from ' || coalesce(was, 'unknown') || ' to ' || coalesce(is_at, 'unknown');
        kind := 'move';
        came_from := was;
        went_to := is_at;
    elsif home_was is distinct from home_is then
        -- a new home while it's away (in Sickbay or staying in an
        -- introcage): it goes there when it returns
        words := 'Home changed from ' || coalesce(home_was, 'unknown') || ' to ' || coalesce(home_is, 'unknown');
        kind := 'home';
        came_from := home_was;
        went_to := home_is;
    end if;
    if words is not null then
        if nullif(btrim(new.move_reason), '') is not null then
            words := words || ': ' || btrim(new.move_reason);
        end if;
        insert into public.monkey_records
            (monkey_id, section, record_date, category, details, logged_by, logged_by_name,
             move_kind, from_place, to_place)
        values
            (new.id, 'rehabilitation', coalesce(new.moved_on, current_date), 'movement',
             btrim(left(words, 1000)), auth.uid(), public.my_name(),
             kind, came_from, went_to);
    end if;
    -- (passed through only: never kept on the monkey)
    new.moved_on := null;
    new.move_reason := null;
    return new;
end;
$$;

------------------------------------------------------------------------
-- The correction
------------------------------------------------------------------------
--   to_introcage  the introcage they should be in, or null: Sickbay
--   fed           a troop monkey going from Sickbay to an introcage: who
--                 feeds them there ('sickbay' or 'local_team'), else null
create or replace function public.correct_place(
    target bigint, to_introcage bigint, moved date, reason text, fed text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    m        public.monkeys;
    r        public.monkey_records;
    was      text;
    right_at text;
    since    date;
    old_note text;
    new_note text := nullif(btrim(reason), '');
    was_words text;
    words    text;
begin
    if not public.is_editor() then
        raise exception 'Only editors can correct a move' using errcode = '42501';
    end if;

    select * into m from public.monkeys where id = target and status = 'sanctuary' for update;
    if not found or not (m.in_sickbay or m.stay_introcage_id is not null) then
        raise exception 'This monkey is at home now, so there is no move to correct. Please refresh the page.';
    end if;

    was := private.place_text(m.in_sickbay, m.stay_introcage_id, m.introcage_id, m.troop_id);
    right_at := private.place_text(to_introcage is null, to_introcage, m.introcage_id, m.troop_id);
    if right_at is null or right_at = was or to_introcage = m.introcage_id then
        raise exception 'Please choose a different place. If they should be at home, use Return.';
    end if;
    since := case when m.in_sickbay then m.sickbay_since else m.stay_since end;
    old_note := nullif(btrim(case when m.in_sickbay then m.sickbay_note else m.stay_note end), '');

    -- The move's own record: to where they are now, on that date...
    select * into r from public.monkey_records
    where monkey_id = target and category = 'movement' and move_kind = 'move'
      and to_place = was and record_date = since
    order by id desc limit 1;
    -- ...or their latest move, if it was to there (its date changed since),
    -- or to the right place (already put right by hand)
    if not found then
        select * into r from public.monkey_records
        where monkey_id = target and category = 'movement' and move_kind = 'move'
        order by record_date desc, id desc limit 1;
        if not found or (r.to_place is distinct from was and r.to_place is distinct from right_at) then
            raise exception 'The Movement record for this move could not be found, so nothing was changed. Untick Correction to log a new move.';
        end if;
    end if;
    if r.from_place = right_at then
        raise exception 'They were already in % before this move, so it can''t be corrected to there. Untick Correction to log a new move.', right_at;
    end if;

    -- (its reason and date: kept as they are in the record, unless changed)
    was_words := 'Moved from ' || coalesce(r.from_place, 'unknown') || ' to ' || coalesce(r.to_place, 'unknown');
    words := 'Moved from ' || coalesce(r.from_place, 'unknown') || ' to ' || right_at;
    if new_note is not distinct from old_note and starts_with(r.details, was_words) then
        words := words || substr(r.details, length(was_words) + 1);
    elsif new_note is not null then
        words := words || ': ' || new_note;
    end if;

    perform set_config('vervetdb.correcting', 'on', true);
    update public.monkeys set
        in_sickbay = (to_introcage is null),
        sickbay_since = case when to_introcage is null then coalesce(moved, since) end,
        sickbay_note = case when to_introcage is null then new_note end,
        stay_introcage_id = to_introcage,
        stay_since = case when to_introcage is not null then coalesce(moved, since) end,
        stay_note = case when to_introcage is not null then new_note end,
        fed_by = case when to_introcage is not null then coalesce(fed, fed_by) else fed_by end
    where id = target;
    perform set_config('vervetdb.correcting', '', true);

    update public.monkey_records set
        to_place = right_at,
        details = btrim(left(words, 1000)),
        record_date = case when moved is null or moved = since then record_date else moved end
    where id = r.id;
end;
$$;

revoke all on function public.correct_place(bigint, bigint, date, text, text) from public, anon;
grant execute on function public.correct_place(bigint, bigint, date, text, text) to authenticated;

commit;

-- (so the app sees it straight away)
notify pgrst, 'reload schema';

select 'ready' as corrections;
