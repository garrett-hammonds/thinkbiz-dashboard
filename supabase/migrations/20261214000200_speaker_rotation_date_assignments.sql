-- Lets directors and admins choose who presents on a specific date, on top of
-- the rotation order.
--
-- A director picks a date on /speakers and a member. The two trade dates: the
-- picked member presents on that date, and the member who had it takes the
-- picked member's next date. Both dates are stored in
-- speaker_rotation_assignments ("pinned"), so the trade holds even when it
-- spans more than one trip through the rotation. Every other date still comes
-- from the rotation order, which keeps moving forward after each meeting.
--
--   * speaker_rotation_schedule now returns the pinned member on a pinned date.
--   * speaker_rotation_swap(club, date, member, by) makes the trade and
--     returns the other date (NULL when nothing changed).
--   * speaker_rotation_unpin(club, date) puts a date (and its partner date)
--     back on the rotation.
--   * A member who leaves the rotation has their trades undone; those dates
--     fall back to the rotation. Marking a pinned date as "no meeting" undoes its trade.
--
-- Service role only, like the other speaker_rotation_* functions. Safe to
-- replay.

DO $mig$
BEGIN
  IF to_regclass('public.speaker_rotation') IS NULL
     OR to_regprocedure('private.speaker_rotation_normalize(uuid)') IS NULL THEN
    RAISE NOTICE 'speaker_rotation_date_assignments skipped: rotation schema not present';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS public.speaker_rotation_assignments (
    club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    meeting_date date NOT NULL,
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    -- The other date of the trade (undoing one side undoes both).
    pair_date date,
    created_by uuid REFERENCES public.members(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (club_id, meeting_date)
  );
  CREATE INDEX IF NOT EXISTS speaker_rotation_assignments_member_idx
    ON public.speaker_rotation_assignments (member_id);
  ALTER TABLE public.speaker_rotation_assignments ENABLE ROW LEVEL SECURITY;

  -- Schedule: rotation order, with pinned dates applied. ------------------
  -- Internal version (no caller check), also used from the member triggers,
  -- which can run under a member's own session.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_schedule_internal(p_club uuid, p_until date)
  RETURNS TABLE (meeting_date date, member_id uuid, slot integer)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_date date;
    v_n integer;
    v_pinned uuid;
    i integer := 0;
  BEGIN
    v_date := speaker_rotation_normalize(p_club);
    SELECT count(*) INTO v_n FROM speaker_rotation r WHERE r.club_id = p_club;
    IF v_n = 0 THEN
      RETURN;
    END IF;
    WHILE v_date <= p_until AND i < 200 LOOP
      meeting_date := v_date;
      slot := i;
      SELECT a.member_id INTO v_pinned FROM speaker_rotation_assignments a
       WHERE a.club_id = p_club AND a.meeting_date = v_date;
      IF v_pinned IS NOT NULL THEN
        member_id := v_pinned;
      ELSE
        SELECT r.member_id INTO member_id FROM speaker_rotation r
         WHERE r.club_id = p_club AND r.position = i % v_n;
      END IF;
      RETURN NEXT;
      i := i + 1;
      v_date := speaker_rotation_next_meeting(p_club, v_date + 1);
    END LOOP;
  END;
  $fn$;

  REVOKE ALL ON FUNCTION private.speaker_rotation_schedule_internal(uuid, date) FROM PUBLIC, anon, authenticated;

  CREATE OR REPLACE FUNCTION public.speaker_rotation_schedule(p_club uuid, p_until date)
  RETURNS TABLE (meeting_date date, member_id uuid, slot integer)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  BEGIN
    PERFORM speaker_rotation_assert_service();
    RETURN QUERY SELECT * FROM speaker_rotation_schedule_internal(p_club, p_until);
  END;
  $fn$;

  -- Trade dates. ------------------------------------------------------------
  CREATE OR REPLACE FUNCTION public.speaker_rotation_swap(p_club uuid, p_date date, p_member uuid, p_by uuid)
  RETURNS date
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_n integer;
    v_current uuid;
    v_other date;
    v_until date;
  BEGIN
    PERFORM speaker_rotation_assert_service();
    PERFORM speaker_rotation_normalize(p_club);

    IF p_date < speaker_rotation_today() THEN
      RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM speaker_rotation WHERE club_id = p_club AND member_id = p_member) THEN
      RETURN NULL;
    END IF;
    SELECT count(*) INTO v_n FROM speaker_rotation WHERE club_id = p_club;

    -- Far enough out to find the picked member's next date after p_date.
    v_until := p_date + (v_n + 8) * 7;

    SELECT s.member_id INTO v_current
      FROM speaker_rotation_schedule_internal(p_club, v_until) s
     WHERE s.meeting_date = p_date;
    -- Not a meeting date (or a "no meeting" date), or no change.
    IF v_current IS NULL OR v_current = p_member THEN
      RETURN NULL;
    END IF;

    SELECT min(s.meeting_date) INTO v_other
      FROM speaker_rotation_schedule_internal(p_club, v_until) s
     WHERE s.member_id = p_member AND s.meeting_date <> p_date;

    -- Any older trades that touch these dates stop pointing at them.
    UPDATE speaker_rotation_assignments SET pair_date = NULL
     WHERE club_id = p_club AND pair_date IN (p_date, v_other);

    INSERT INTO speaker_rotation_assignments (club_id, meeting_date, member_id, pair_date, created_by)
    VALUES (p_club, p_date, p_member, v_other, p_by)
    ON CONFLICT (club_id, meeting_date) DO UPDATE
      SET member_id = EXCLUDED.member_id, pair_date = EXCLUDED.pair_date,
          created_by = EXCLUDED.created_by, created_at = now();

    IF v_other IS NOT NULL THEN
      INSERT INTO speaker_rotation_assignments (club_id, meeting_date, member_id, pair_date, created_by)
      VALUES (p_club, v_other, v_current, p_date, p_by)
      ON CONFLICT (club_id, meeting_date) DO UPDATE
        SET member_id = EXCLUDED.member_id, pair_date = EXCLUDED.pair_date,
            created_by = EXCLUDED.created_by, created_at = now();
    END IF;

    RETURN coalesce(v_other, p_date);
  END;
  $fn$;

  -- Undo a trade (both of its dates go back to the rotation). ---------------
  CREATE OR REPLACE FUNCTION public.speaker_rotation_unpin(p_club uuid, p_date date)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_pair date;
  BEGIN
    PERFORM speaker_rotation_assert_service();
    SELECT pair_date INTO v_pair FROM speaker_rotation_assignments
     WHERE club_id = p_club AND meeting_date = p_date;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    DELETE FROM speaker_rotation_assignments
     WHERE club_id = p_club
       AND (meeting_date = p_date
            OR (v_pair IS NOT NULL AND meeting_date = v_pair AND pair_date = p_date));
    RETURN true;
  END;
  $fn$;

  -- Leaving the rotation also drops the member's pinned dates. -------------
  CREATE OR REPLACE FUNCTION private.speaker_rotation_remove(p_club uuid, p_member uuid, p_reason text)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_start date;
    v_pos integer;
    v_n integer;
    v_slot date;
    v_replacement uuid;
    v_name text;
    v_change uuid;
  BEGIN
    v_start := speaker_rotation_normalize(p_club);

    SELECT position INTO v_pos
      FROM speaker_rotation WHERE club_id = p_club AND member_id = p_member;
    IF v_pos IS NULL THEN
      RETURN NULL;
    END IF;

    -- Their next date: a pinned date if it comes first, else their rotation slot.
    v_slot := speaker_rotation_slot_date(p_club, v_start, v_pos);
    SELECT least(v_slot, min(meeting_date)) INTO v_slot
      FROM speaker_rotation_assignments
     WHERE club_id = p_club AND member_id = p_member AND meeting_date >= v_start;

    -- Undo their trades: their pinned dates and the partner dates.
    DELETE FROM speaker_rotation_assignments a
     WHERE a.club_id = p_club
       AND (a.member_id = p_member
            OR a.pair_date IN (SELECT b.meeting_date FROM speaker_rotation_assignments b
                                WHERE b.club_id = p_club AND b.member_id = p_member));

    DELETE FROM speaker_rotation WHERE club_id = p_club AND member_id = p_member;
    UPDATE speaker_rotation SET position = position - 1
     WHERE club_id = p_club AND position > v_pos;

    SELECT count(*) INTO v_n FROM speaker_rotation WHERE club_id = p_club;
    IF v_n > 0 THEN
      SELECT s.member_id INTO v_replacement
        FROM speaker_rotation_schedule_internal(p_club, v_slot) s
       WHERE s.meeting_date = v_slot;
    END IF;

    SELECT trim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))
      INTO v_name FROM members WHERE id = p_member;

    INSERT INTO speaker_rotation_changes
      (club_id, removed_member_id, removed_member_name, reason, slot_date, replacement_member_id)
    VALUES
      (p_club, CASE WHEN p_reason = 'deleted' THEN NULL ELSE p_member END, v_name, p_reason, v_slot, v_replacement)
    RETURNING id INTO v_change;
    RETURN v_change;
  END;
  $fn$;

  -- "No meeting" on a pinned date undoes that trade. ------------------------
  CREATE OR REPLACE FUNCTION public.speaker_rotation_set_skip(p_club uuid, p_date date, p_skip boolean, p_by uuid, p_note text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_pair date;
  BEGIN
    PERFORM speaker_rotation_assert_service();
    PERFORM speaker_rotation_normalize(p_club);
    IF p_skip THEN
      SELECT pair_date INTO v_pair FROM speaker_rotation_assignments
       WHERE club_id = p_club AND meeting_date = p_date;
      DELETE FROM speaker_rotation_assignments
       WHERE club_id = p_club
         AND (meeting_date = p_date OR (v_pair IS NOT NULL AND meeting_date = v_pair AND pair_date = p_date));
      INSERT INTO speaker_rotation_skips (club_id, meeting_date, note, created_by)
      VALUES (p_club, p_date, nullif(trim(coalesce(p_note, '')), ''), p_by)
      ON CONFLICT (club_id, meeting_date) DO UPDATE SET note = EXCLUDED.note;
    ELSE
      DELETE FROM speaker_rotation_skips WHERE club_id = p_club AND meeting_date = p_date;
    END IF;
    -- Keep start_date pointing at the next real meeting.
    UPDATE speaker_rotation_settings
       SET start_date = speaker_rotation_next_meeting(p_club, speaker_rotation_today()), updated_at = now()
     WHERE club_id = p_club;
  END;
  $fn$;

  REVOKE ALL ON FUNCTION public.speaker_rotation_swap(uuid, date, uuid, uuid) FROM PUBLIC, anon, authenticated;
  REVOKE ALL ON FUNCTION public.speaker_rotation_unpin(uuid, date) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.speaker_rotation_swap(uuid, date, uuid, uuid) TO service_role;
  GRANT EXECUTE ON FUNCTION public.speaker_rotation_unpin(uuid, date) TO service_role;
END;
$mig$;
