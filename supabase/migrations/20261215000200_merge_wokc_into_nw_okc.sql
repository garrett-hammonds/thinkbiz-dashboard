-- Merge the Tuesday Mornings WOKC club into Tuesday Mornings NW OKC.
--
-- Director request (2026-12-15): every Tuesday and Thursday morning club meets
-- as one club, Tuesday 9:30am at Project 3810 (3810 N Tulsa Ave). The NW OKC
-- club already meets there; the Thursday morning club was archived on
-- 2026-12-11. That leaves the WOKC club (500 N Meridian), whose active roster
-- is handled as the owner approved:
--
--   * The member in the Residential Mortgages seat moves to NW OKC and takes
--     the open Residential Mortgages seat there.
--   * The member in the Roofing & Gutters seat moves to NW OKC with no seat;
--     that seat is already filled there, so a director decides.
--   * Three members whose Stripe subscriptions are canceled and who hold no
--     seat are deactivated (same as the roster's Remove member action).
--   * The WOKC club is archived (archived_at + is_public = false, never a hard
--     delete). 20261215000100_archive_chat_with_club.sql archives its chat.
--
-- Every step is keyed to these ids and to the members still being active in
-- WOKC, so it is a no-op on preview branches and on a second run.

DO $mig$
DECLARE
  wokc  constant uuid := '080dd2d5-5559-4d9e-9b46-57c6e33ae5e3';
  nwokc constant uuid := '421e996b-b03e-4820-a898-1566576f62b8';
  movers constant uuid[] := ARRAY[
    '20e6dff8-8488-40c0-8413-64b7b557dbe8',  -- Residential Mortgages
    'bd0345f9-cd06-4eab-b8e5-f4dc316c57ee'   -- Roofing & Gutters (no seat in NW OKC)
  ];
  canceled constant uuid[] := ARRAY[
    '14959746-7b75-423e-9c62-4832dbd86662',
    '928ecc51-521f-4b6a-a959-93282037b2cb',
    'add749b0-7064-4e26-b465-a64756d42b47'
  ];
BEGIN
  -- Separate checks: a single IF would plan the clubs lookups even when the
  -- table is missing (preview branches) and fail there.
  IF to_regclass('public.clubs') IS NULL THEN
    RAISE NOTICE 'merge_wokc_into_nw_okc skipped: clubs not present';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM clubs WHERE id = wokc AND archived_at IS NULL)
     OR NOT EXISTS (SELECT 1 FROM clubs WHERE id = nwokc AND archived_at IS NULL) THEN
    RAISE NOTICE 'merge_wokc_into_nw_okc skipped: clubs not present or already merged';
    RETURN;
  END IF;

  -- Canceled, unseated members: deactivate.
  UPDATE members
     SET is_active = false, is_public = false
   WHERE id = ANY (canceled)
     AND current_club_id = wokc
     AND is_active
     -- Only if still canceled and unseated when this runs.
     AND subscription_status = 'canceled'
     AND NOT EXISTS (SELECT 1 FROM club_seats s WHERE s.member_id = members.id);

  -- Free the movers' WOKC seats, then move them.
  UPDATE club_seats
     SET member_id = NULL, status = 'open'
   WHERE club_id = wokc
     AND member_id = ANY (movers);

  UPDATE members
     SET current_club_id = nwokc
   WHERE id = ANY (movers)
     AND current_club_id = wokc
     AND is_active;

  -- Residential Mortgages seat in NW OKC, only if it is still open.
  UPDATE club_seats
     SET member_id = '20e6dff8-8488-40c0-8413-64b7b557dbe8', status = 'filled'
   WHERE club_id = nwokc
     AND industry_slug = 'residential-mortgages'
     AND member_id IS NULL
     AND status = 'open';

  -- Retire WOKC once nobody active is left in it.
  IF NOT EXISTS (SELECT 1 FROM members WHERE current_club_id = wokc AND is_active) THEN
    UPDATE clubs
       SET archived_at = now(), is_public = false
     WHERE id = wokc;
  ELSE
    RAISE NOTICE 'merge_wokc_into_nw_okc: WOKC still has active members, not archived';
  END IF;
END;
$mig$;
