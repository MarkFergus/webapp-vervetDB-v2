-- Deworming: Replace Photo + Resubmit on a submitted sheet (2026-12-13).
-- While a sheet waits for approval, editors and admins can swap the photo of
-- the paper sheet for a new one (or more) and Resubmit it: the new photos
-- replace the old, and Submitted By becomes whoever resubmitted it. The
-- results stay as they are. (The photos themselves are uploaded as before:
-- editors can add to the deworming-sheets bucket.)
-- Safe to run more than once.
--
-- Run once in Supabase: SQL Editor → New query → paste all of this → Run.
-- (If asked about RLS, choose the option that runs WITHOUT adding RLS.)
-- Run it BEFORE the app update goes live.

create or replace function public.resubmit_deworming_photos(sheet bigint, photos text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    stage text;
begin
    if not public.is_editor() or public.is_limited() then
        raise exception 'Only editors and admins can resubmit deworming' using errcode = '42501';
    end if;
    select s.status into stage from public.deworming_sheets s where s.id = sheet for update;
    if not found then
        raise exception 'That deworming list no longer exists.' using errcode = 'P0001';
    end if;
    if stage <> 'submitted' then
        raise exception 'Only a sheet waiting for approval can be resubmitted.' using errcode = 'P0001';
    end if;
    if coalesce(cardinality(photos), 0) = 0 then
        raise exception 'Please upload a photo of the deworming sheet before resubmitting.' using errcode = 'P0001';
    end if;
    -- (the sheet's own photos only: "<sheet id>/…")
    if exists (select 1 from unnest(photos) p where p not like sheet::text || '/%' or char_length(p) > 200) then
        raise exception 'That photo doesn''t belong to this sheet.' using errcode = 'P0001';
    end if;

    update public.deworming_sheets s set
        photos = resubmit_deworming_photos.photos,
        submitted_by = auth.uid(),
        submitted_by_name = public.my_name(),
        submitted_at = now()
    where s.id = sheet;
end;
$$;

revoke all on function public.resubmit_deworming_photos(bigint, text[]) from public, anon;
grant execute on function public.resubmit_deworming_photos(bigint, text[]) to authenticated;

-- Check: should say ready
select case when exists (
    select 1 from pg_proc where proname = 'resubmit_deworming_photos'
) then 'ready' else 'not updated' end as resubmit_photo;
