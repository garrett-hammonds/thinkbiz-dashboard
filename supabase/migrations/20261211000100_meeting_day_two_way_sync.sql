-- Keep a club's two meeting-day columns from drifting apart, and keep the
-- featured presenter schedule on the club's real meeting day.
--
-- Background: clubs has a text `day_of_week` ("Tuesday", shown on the website
-- and the apply page) and a numeric `meeting_day` (0=Sunday .. 6=Saturday, used
-- by attendance and the presenter rotation). 20260928000100 copied meeting_day
-- into day_of_week, but only in that direction. When day_of_week was edited on
-- its own, meeting_day kept the old value. That is how chapter 6 (Tuesday
-- Evenings) ended up with day_of_week 'Tuesday' and meeting_day 1 (Monday), so
-- its presenter page listed Monday dates.
--
-- This migration:
--   1. Syncs both ways: a meeting_day change sets day_of_week (as before), and a
--      day_of_week change on its own sets meeting_day.
--   2. When meeting_day changes, moves the club's rotation start date and its
--      "no meeting" dates to the new weekday of the same week, so the order and
--      the director's holiday skips carry over.
--   3. Fixes clubs that have already drifted (chapter 6 today).
--   4. Rewrites the member trigger so the "who joins the rotation on their own"
--      rule is written out instead of depending on NULL logic. Behavior is the
--      same: a member joins once they are active in a club and have a
--      non-canceled subscription, or right away when they are a director, an
--      admin or billing exempt. A brand-new member with no subscription yet
--      waits until they pay (directors can add them sooner from /speakers).
--
-- The to_regclass guards make this a no-op on preview branches without the
-- baseline schema, and every step is safe to replay.

DO $mig$
BEGIN
  IF to_regclass('public.clubs') IS NULL OR to_regclass('public.speaker_rotation') IS NULL THEN
    RAISE NOTICE 'meeting_day_two_way_sync skipped: baseline schema not present';
    RETURN;
  END IF;

  -- 1. Two-way sync ---------------------------------------------------------
  CREATE OR REPLACE FUNCTION public.sync_club_day_of_week()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
  AS $fn$
  DECLARE
    v_names text[] := ARRAY['Sunday', 'Monday', 'Tuesday', 'Wednesday',
                            'Thursday', 'Friday', 'Saturday'];
    v_idx integer;
  BEGIN
    IF TG_OP = 'INSERT' OR NEW.meeting_day IS DISTINCT FROM OLD.meeting_day THEN
      IF NEW.meeting_day IS NOT NULL THEN
        NEW.day_of_week := v_names[NEW.meeting_day + 1];
        RETURN NEW;
      END IF;
    END IF;

    IF NEW.day_of_week IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.day_of_week IS DISTINCT FROM OLD.day_of_week) THEN
      v_idx := array_position(
        ARRAY['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
        lower(trim(NEW.day_of_week))
      );
      IF v_idx IS NOT NULL THEN
        NEW.meeting_day := v_idx - 1;
        NEW.day_of_week := v_names[v_idx];
      END IF;
    END IF;
    RETURN NEW;
  END;
  $fn$;

  DROP TRIGGER IF EXISTS clubs_sync_day_of_week ON public.clubs;
  CREATE TRIGGER clubs_sync_day_of_week
    BEFORE INSERT OR UPDATE OF meeting_day, day_of_week ON public.clubs
    FOR EACH ROW EXECUTE FUNCTION public.sync_club_day_of_week();

  -- 2. Move rotation dates with the meeting day -----------------------------
  CREATE OR REPLACE FUNCTION private.speaker_rotation_club_day_changed()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_shift integer;
  BEGIN
    IF OLD.meeting_day IS NULL OR NEW.meeting_day IS NULL THEN
      RETURN NEW;
    END IF;
    -- Days from the old weekday to the new one, within the same week
    -- (Monday to Tuesday is +1, Tuesday to Monday is -1).
    v_shift := (NEW.meeting_day - OLD.meeting_day + 7) % 7;
    IF v_shift > 3 THEN
      v_shift := v_shift - 7;
    END IF;
    IF v_shift = 0 THEN
      RETURN NEW;
    END IF;

    UPDATE speaker_rotation_skips
       SET meeting_date = meeting_date + v_shift
     WHERE club_id = NEW.id;
    UPDATE speaker_rotation_settings
       SET start_date = start_date + v_shift, updated_at = now()
     WHERE club_id = NEW.id;
    RETURN NEW;
  END;
  $fn$;

  REVOKE ALL ON FUNCTION private.speaker_rotation_club_day_changed() FROM PUBLIC;

  DROP TRIGGER IF EXISTS speaker_rotation_club_day_changed ON public.clubs;
  CREATE TRIGGER speaker_rotation_club_day_changed
    AFTER UPDATE ON public.clubs
    FOR EACH ROW
    WHEN (OLD.meeting_day IS DISTINCT FROM NEW.meeting_day)
    EXECUTE FUNCTION private.speaker_rotation_club_day_changed();

  -- 3. Fix clubs that already drifted ---------------------------------------
  -- The website text is the day each club advertises, so it wins. Setting
  -- meeting_day here also makes the trigger above move the rotation dates.
  UPDATE public.clubs
     SET meeting_day = array_position(
           ARRAY['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
           lower(trim(day_of_week))
         ) - 1
   WHERE meeting_day IS NOT NULL
     AND array_position(
           ARRAY['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
           lower(trim(day_of_week))
         ) - 1 IS DISTINCT FROM meeting_day
     AND array_position(
           ARRAY['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
           lower(trim(day_of_week))
         ) IS NOT NULL;

  -- 4. Member trigger with the joining rule written out ---------------------
  CREATE OR REPLACE FUNCTION private.speaker_rotation_member_sync()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_exempt boolean;
    v_canceled boolean;
    v_stays boolean;
    v_joins boolean;
    v_reason text;
    r record;
  BEGIN
    IF TG_OP = 'DELETE' THEN
      FOR r IN SELECT club_id FROM speaker_rotation WHERE member_id = OLD.id LOOP
        PERFORM speaker_rotation_remove(r.club_id, OLD.id, 'deleted');
      END LOOP;
      RETURN OLD;
    END IF;

    v_exempt := coalesce(NEW.billing_exempt, false)
             OR coalesce(NEW.club_director, false)
             OR coalesce(NEW.is_admin, false);
    v_canceled := NEW.subscription_status IS NOT DISTINCT FROM 'canceled' AND NOT v_exempt;

    -- Who may stay in a club's rotation: active in that club and not canceled.
    -- (A member a director added before they paid stays.)
    v_stays := coalesce(NEW.is_active, false) AND NEW.current_club_id IS NOT NULL AND NOT v_canceled;

    FOR r IN SELECT club_id FROM speaker_rotation
              WHERE member_id = NEW.id
                AND (NOT v_stays OR club_id IS DISTINCT FROM NEW.current_club_id) LOOP
      v_reason := CASE
        WHEN coalesce(NEW.is_active, false) = false THEN 'removed'
        WHEN v_canceled THEN 'canceled'
        ELSE 'moved'
      END;
      PERFORM speaker_rotation_remove(r.club_id, NEW.id, v_reason);
    END LOOP;

    -- Who joins on their own: may stay, and has paid (any non-canceled
    -- subscription) or is never billed. New members with no subscription yet
    -- join when their first payment comes in.
    v_joins := v_stays AND (NEW.subscription_status IS NOT NULL OR v_exempt);

    IF v_joins AND EXISTS (
      SELECT 1 FROM clubs WHERE id = NEW.current_club_id AND archived_at IS NULL
    ) THEN
      PERFORM speaker_rotation_add(NEW.current_club_id, NEW.id);
    END IF;
    RETURN NEW;
  END;
  $fn$;
END;
$mig$;
