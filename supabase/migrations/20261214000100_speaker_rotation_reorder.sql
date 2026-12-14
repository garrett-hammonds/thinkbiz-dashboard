-- Lets directors and admins set the whole featured presenter order at once
-- (drag and drop or keyboard on /speakers), instead of one swap at a time.
--
-- public.speaker_rotation_reorder(p_club, p_order) takes the club's rotation
-- as an array of member ids, first = presents at the next meeting. The array
-- must hold exactly the members who are in the rotation right now, each once;
-- otherwise nothing changes and it returns false (for example when someone
-- joined or left while the director had the page open).
--
-- The rotation is normalized first, so position 0 is always the next meeting
-- when the new order is written. Service role only, like the other
-- speaker_rotation_* functions. Safe to replay.

DO $mig$
BEGIN
  IF to_regclass('public.speaker_rotation') IS NULL
     OR to_regprocedure('private.speaker_rotation_normalize(uuid)') IS NULL THEN
    RAISE NOTICE 'speaker_rotation_reorder skipped: rotation schema not present';
    RETURN;
  END IF;

  CREATE OR REPLACE FUNCTION public.speaker_rotation_reorder(p_club uuid, p_order uuid[])
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_n integer;
    v_len integer := coalesce(array_length(p_order, 1), 0);
  BEGIN
    PERFORM speaker_rotation_assert_service();
    PERFORM speaker_rotation_normalize(p_club);

    SELECT count(*) INTO v_n FROM speaker_rotation WHERE club_id = p_club;
    IF v_n = 0 OR v_len <> v_n THEN
      RETURN false;
    END IF;
    -- Every id once, and every one of them in this club's rotation.
    IF (SELECT count(DISTINCT x) FROM unnest(p_order) AS x) <> v_n THEN
      RETURN false;
    END IF;
    IF (SELECT count(*) FROM speaker_rotation r
         WHERE r.club_id = p_club AND r.member_id = ANY (p_order)) <> v_n THEN
      RETURN false;
    END IF;

    -- (club_id, position) is unique but deferred, so one UPDATE can reshuffle.
    UPDATE speaker_rotation r
       SET position = o.ord - 1
      FROM unnest(p_order) WITH ORDINALITY AS o(member_id, ord)
     WHERE r.club_id = p_club AND r.member_id = o.member_id;
    RETURN true;
  END;
  $fn$;

  REVOKE ALL ON FUNCTION public.speaker_rotation_reorder(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.speaker_rotation_reorder(uuid, uuid[]) TO service_role;
END;
$mig$;
