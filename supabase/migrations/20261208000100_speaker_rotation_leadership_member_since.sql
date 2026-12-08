-- Featured presenter rotation, leadership labels, and "Member since".
--
-- 1. Leadership labels: members.leadership_labels holds free-text labels a
--    director or admin writes for a member (e.g. "Vice President",
--    "Membership Chair"). There is no fixed list yet.
--
-- 2. Member since: members.member_since already existed but was only filled
--    for some imported members. New members now get it automatically on the
--    day they become active (insert, or is_active false -> true), and
--    directors/admins can correct it from the roster. Members cannot change
--    either column on their own row (added to the privileged-column guard).
--
-- 3. Speaker rotation: each club has an ordered, repeating list of members.
--    The list is stored as positions 0..n-1, where position 0 presents at the
--    club's next meeting (speaker_rotation_settings.start_date) and position k
--    presents at the k-th meeting after it. Skipped dates (no meeting) are
--    passed over. Before every change the list is "normalized" so start_date
--    is the next meeting, which keeps position == "weeks from now".
--
--    * A member who joins a club (becomes active there) is added to the end.
--    * A member who leaves (removed, deactivated, canceled, moved club or
--      deleted) is taken out and everyone after them moves up one meeting.
--      A speaker_rotation_changes row records who now presents in the
--      leaving member's slot; the dashboard notifies that member and the
--      club's directors (webhook on insert, daily cron as a backstop).
--    * Directors can reorder, skip a date, or take a member out of the
--      rotation (speaker_rotation_exclusions) so automatic sync does not put
--      them back.
--
-- All tables are service-role only (RLS on, no policies). The dashboard reads
-- and writes them through the service-role client with checks in code.
--
-- The webhook trigger reads its shared secret from Vault
-- ('dashboard_webhook_secret', same value as the dashboard's
-- CHAT_WEBHOOK_SECRET). Without that secret the trigger does nothing and the
-- daily cron sends the notifications instead.

DO $mig$
BEGIN
  IF to_regclass('public.members') IS NULL OR to_regclass('public.clubs') IS NULL THEN
    RAISE NOTICE 'speaker_rotation migration skipped: baseline schema not present';
    RETURN;
  END IF;

  -- 1. Leadership labels ---------------------------------------------------
  ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS leadership_labels text[] NOT NULL DEFAULT '{}';

  -- Guard: members may not set their own labels or member_since.
  CREATE OR REPLACE FUNCTION public.enforce_members_privileged_columns()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $fn$
  DECLARE
    protected_cols text[] := ARRAY[
      'is_admin',
      'club_director',
      'is_active',
      'current_club_id',
      'club_id',
      'auth_user_id',
      'subscription_status',
      'subscription_current_period_end',
      'stripe_customer_id',
      'stripe_subscription_id',
      'billing_exempt',
      'leadership_labels',
      'member_since'
    ];
    col text;
    old_json jsonb := to_jsonb(OLD);
    new_json jsonb := to_jsonb(NEW);
  BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN
      RETURN NEW;
    END IF;

    FOREACH col IN ARRAY protected_cols LOOP
      IF (old_json ? col) AND (new_json ? col)
         AND (old_json -> col) IS DISTINCT FROM (new_json -> col) THEN
        RAISE EXCEPTION
          'Updating members.% is not permitted for role %', col, current_user
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    END LOOP;

    RETURN NEW;
  END;
  $fn$;

  -- 2. Member since default --------------------------------------------------
  CREATE OR REPLACE FUNCTION public.members_default_member_since()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
  AS $fn$
  BEGIN
    IF NEW.member_since IS NULL AND NEW.is_active IS TRUE
       AND (TG_OP = 'INSERT' OR OLD.is_active IS DISTINCT FROM TRUE) THEN
      NEW.member_since := (now() AT TIME ZONE 'America/Chicago')::date;
    END IF;
    RETURN NEW;
  END;
  $fn$;

  CREATE OR REPLACE TRIGGER members_default_member_since
    BEFORE INSERT OR UPDATE OF is_active ON public.members
    FOR EACH ROW EXECUTE FUNCTION public.members_default_member_since();

  -- 3. Speaker rotation tables -------------------------------------------------
  CREATE TABLE IF NOT EXISTS public.speaker_rotation_settings (
    club_id uuid PRIMARY KEY REFERENCES public.clubs(id) ON DELETE CASCADE,
    -- The meeting date that position 0 presents.
    start_date date NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS public.speaker_rotation (
    club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position >= 0),
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (club_id, member_id),
    CONSTRAINT speaker_rotation_club_position_key UNIQUE (club_id, position) DEFERRABLE INITIALLY DEFERRED
  );
  CREATE INDEX IF NOT EXISTS speaker_rotation_member_idx ON public.speaker_rotation (member_id);

  CREATE TABLE IF NOT EXISTS public.speaker_rotation_skips (
    club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    meeting_date date NOT NULL,
    note text,
    created_by uuid REFERENCES public.members(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (club_id, meeting_date)
  );

  CREATE TABLE IF NOT EXISTS public.speaker_rotation_exclusions (
    club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    created_by uuid REFERENCES public.members(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (club_id, member_id)
  );

  CREATE TABLE IF NOT EXISTS public.speaker_rotation_changes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    removed_member_id uuid REFERENCES public.members(id) ON DELETE SET NULL,
    removed_member_name text,
    -- removed | canceled | moved | deleted | excluded
    reason text NOT NULL,
    -- The meeting the leaving member was next scheduled for.
    slot_date date,
    -- Who presents on slot_date now (NULL when the rotation is empty).
    replacement_member_id uuid REFERENCES public.members(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    notified_at timestamptz
  );
  CREATE INDEX IF NOT EXISTS speaker_rotation_changes_pending_idx
    ON public.speaker_rotation_changes (created_at) WHERE notified_at IS NULL;

  CREATE TABLE IF NOT EXISTS public.speaker_rotation_reminders (
    club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    meeting_date date NOT NULL,
    member_id uuid REFERENCES public.members(id) ON DELETE SET NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (club_id, meeting_date)
  );

  ALTER TABLE public.speaker_rotation_settings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.speaker_rotation ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.speaker_rotation_skips ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.speaker_rotation_exclusions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.speaker_rotation_changes ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.speaker_rotation_reminders ENABLE ROW LEVEL SECURITY;

  -- Speaker notification preferences (opt-out, like the other categories).
  IF to_regclass('public.notification_preferences') IS NOT NULL THEN
    ALTER TABLE public.notification_preferences
      ADD COLUMN IF NOT EXISTS email_speaker boolean NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS push_speaker boolean NOT NULL DEFAULT true;
  END IF;

  -- 4. Rotation functions ------------------------------------------------------

  CREATE SCHEMA IF NOT EXISTS private;

  -- The public speaker_rotation_* functions are callable over the REST API,
  -- so they refuse any caller except the service role (the dashboard server)
  -- or a direct database session (SQL editor, migrations).
  CREATE OR REPLACE FUNCTION private.speaker_rotation_assert_service()
  RETURNS void
  LANGUAGE plpgsql
  STABLE
  AS $fn$
  DECLARE
    v_claims text := current_setting('request.jwt.claims', true);
  BEGIN
    IF v_claims IS NULL OR v_claims = '' THEN
      RETURN;
    END IF;
    IF (v_claims::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION 'speaker rotation functions are server-only' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END;
  $fn$;

  -- Today's date in Oklahoma.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_today()
  RETURNS date
  LANGUAGE sql
  STABLE
  AS $fn$ SELECT (now() AT TIME ZONE 'America/Chicago')::date $fn$;

  -- The club's meeting weekday (0=Sunday). Falls back to the weekday of the
  -- rotation's start date, then to today's weekday.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_meeting_dow(p_club uuid)
  RETURNS integer
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
    SELECT COALESCE(
      (SELECT meeting_day::integer FROM clubs WHERE id = p_club),
      (SELECT extract(dow FROM start_date)::integer FROM speaker_rotation_settings WHERE club_id = p_club),
      extract(dow FROM speaker_rotation_today())::integer
    )
  $fn$;

  -- First meeting date on or after p_from that is not a skipped date.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_next_meeting(p_club uuid, p_from date)
  RETURNS date
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_dow integer := speaker_rotation_meeting_dow(p_club);
    v_date date := p_from + ((v_dow - extract(dow FROM p_from)::integer + 7) % 7);
    i integer := 0;
  BEGIN
    WHILE EXISTS (SELECT 1 FROM speaker_rotation_skips WHERE club_id = p_club AND meeting_date = v_date)
          AND i < 104 LOOP
      v_date := v_date + 7;
      i := i + 1;
    END LOOP;
    RETURN v_date;
  END;
  $fn$;

  -- The p_index-th meeting (0-based) counting from p_start, passing over skips.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_slot_date(p_club uuid, p_start date, p_index integer)
  RETURNS date
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_date date := speaker_rotation_next_meeting(p_club, p_start);
    i integer := 0;
  BEGIN
    WHILE i < p_index LOOP
      v_date := speaker_rotation_next_meeting(p_club, v_date + 1);
      i := i + 1;
    END LOOP;
    RETURN v_date;
  END;
  $fn$;

  -- Rolls the list forward so position 0 is the next meeting's presenter.
  -- Creates the settings row when missing. Locks it, so concurrent changes to
  -- one club run one at a time.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_normalize(p_club uuid)
  RETURNS date
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_start date;
    v_current date;
    v_dow integer;
    v_k integer := 0;
    v_n integer;
    v_d date;
  BEGIN
    INSERT INTO speaker_rotation_settings (club_id, start_date)
    VALUES (p_club, speaker_rotation_next_meeting(p_club, speaker_rotation_today()))
    ON CONFLICT (club_id) DO NOTHING;

    SELECT start_date INTO v_start
      FROM speaker_rotation_settings WHERE club_id = p_club FOR UPDATE;

    v_current := speaker_rotation_next_meeting(p_club, speaker_rotation_today());
    IF v_start = v_current THEN
      RETURN v_current;
    END IF;

    -- Meetings held since start_date (weekly from start_date, minus skips).
    v_d := v_start;
    WHILE v_d < v_current AND v_k < 1000 LOOP
      IF NOT EXISTS (SELECT 1 FROM speaker_rotation_skips WHERE club_id = p_club AND meeting_date = v_d) THEN
        v_k := v_k + 1;
      END IF;
      v_d := v_d + 7;
    END LOOP;

    SELECT count(*) INTO v_n FROM speaker_rotation WHERE club_id = p_club;
    IF v_n > 0 AND v_k % v_n <> 0 THEN
      UPDATE speaker_rotation
         SET position = (position - (v_k % v_n) + v_n) % v_n
       WHERE club_id = p_club;
    END IF;

    UPDATE speaker_rotation_settings
       SET start_date = v_current, updated_at = now()
     WHERE club_id = p_club;
    RETURN v_current;
  END;
  $fn$;

  -- Adds a member to the end of the club's rotation (no-op if already in it
  -- or excluded by a director).
  CREATE OR REPLACE FUNCTION private.speaker_rotation_add(p_club uuid, p_member uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  BEGIN
    IF EXISTS (SELECT 1 FROM speaker_rotation_exclusions WHERE club_id = p_club AND member_id = p_member) THEN
      RETURN;
    END IF;
    PERFORM speaker_rotation_normalize(p_club);
    IF EXISTS (SELECT 1 FROM speaker_rotation WHERE club_id = p_club AND member_id = p_member) THEN
      RETURN;
    END IF;
    INSERT INTO speaker_rotation (club_id, member_id, position)
    SELECT p_club, p_member, COALESCE(max(position) + 1, 0)
      FROM speaker_rotation WHERE club_id = p_club;
  END;
  $fn$;

  -- Takes a member out of the club's rotation. Everyone after them moves up
  -- one meeting, and a change row records who now has their slot.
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

    v_slot := speaker_rotation_slot_date(p_club, v_start, v_pos);

    DELETE FROM speaker_rotation WHERE club_id = p_club AND member_id = p_member;
    UPDATE speaker_rotation SET position = position - 1
     WHERE club_id = p_club AND position > v_pos;

    SELECT count(*) INTO v_n FROM speaker_rotation WHERE club_id = p_club;
    IF v_n > 0 THEN
      SELECT member_id INTO v_replacement
        FROM speaker_rotation WHERE club_id = p_club AND position = v_pos % v_n;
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

  -- Swaps a member with the one before (p_delta = -1) or after (+1).
  CREATE OR REPLACE FUNCTION public.speaker_rotation_move(p_club uuid, p_member uuid, p_delta integer)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_pos integer;
    v_other uuid;
  BEGIN
    PERFORM speaker_rotation_assert_service();
    IF p_delta NOT IN (-1, 1) THEN
      RETURN false;
    END IF;
    PERFORM speaker_rotation_normalize(p_club);
    SELECT position INTO v_pos FROM speaker_rotation WHERE club_id = p_club AND member_id = p_member;
    IF v_pos IS NULL THEN
      RETURN false;
    END IF;
    SELECT member_id INTO v_other FROM speaker_rotation WHERE club_id = p_club AND position = v_pos + p_delta;
    IF v_other IS NULL THEN
      RETURN false;
    END IF;
    UPDATE speaker_rotation SET position = v_pos + p_delta WHERE club_id = p_club AND member_id = p_member;
    UPDATE speaker_rotation SET position = v_pos WHERE club_id = p_club AND member_id = v_other;
    RETURN true;
  END;
  $fn$;

  -- The schedule for every meeting from the next one through p_until
  -- (inclusive), repeating the rotation as often as needed.
  CREATE OR REPLACE FUNCTION public.speaker_rotation_schedule(p_club uuid, p_until date)
  RETURNS TABLE (meeting_date date, member_id uuid, slot integer)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_date date;
    v_n integer;
    i integer := 0;
  BEGIN
    PERFORM speaker_rotation_assert_service();
    v_date := speaker_rotation_normalize(p_club);
    SELECT count(*) INTO v_n FROM speaker_rotation r WHERE r.club_id = p_club;
    IF v_n = 0 THEN
      RETURN;
    END IF;
    WHILE v_date <= p_until AND i < 200 LOOP
      meeting_date := v_date;
      slot := i;
      SELECT r.member_id INTO member_id FROM speaker_rotation r
       WHERE r.club_id = p_club AND r.position = i % v_n;
      RETURN NEXT;
      i := i + 1;
      v_date := speaker_rotation_next_meeting(p_club, v_date + 1);
    END LOOP;
  END;
  $fn$;

  -- A director takes a member out of the rotation (and keeps them out).
  CREATE OR REPLACE FUNCTION public.speaker_rotation_exclude(p_club uuid, p_member uuid, p_by uuid)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  BEGIN
    PERFORM speaker_rotation_assert_service();
    INSERT INTO speaker_rotation_exclusions (club_id, member_id, created_by)
    VALUES (p_club, p_member, p_by)
    ON CONFLICT DO NOTHING;
    RETURN speaker_rotation_remove(p_club, p_member, 'excluded');
  END;
  $fn$;

  -- A director puts an excluded member back (at the end of the rotation).
  CREATE OR REPLACE FUNCTION public.speaker_rotation_include(p_club uuid, p_member uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  BEGIN
    PERFORM speaker_rotation_assert_service();
    DELETE FROM speaker_rotation_exclusions WHERE club_id = p_club AND member_id = p_member;
    PERFORM speaker_rotation_add(p_club, p_member);
  END;
  $fn$;

  -- Marks a meeting date as skipped (no meeting) or un-skips it. The rotation
  -- is normalized first, so nobody loses their turn: the skipped date's
  -- presenter and everyone after them move back one meeting.
  CREATE OR REPLACE FUNCTION public.speaker_rotation_set_skip(p_club uuid, p_date date, p_skip boolean, p_by uuid, p_note text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  BEGIN
    PERFORM speaker_rotation_assert_service();
    PERFORM speaker_rotation_normalize(p_club);
    IF p_skip THEN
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

  -- Keeps rotations in step with membership. Eligible = active, in a club,
  -- and not a canceled billable membership (the same rule as seats).
  CREATE OR REPLACE FUNCTION private.speaker_rotation_member_sync()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_eligible boolean;
    v_canceled boolean;
    v_reason text;
    r record;
  BEGIN
    IF TG_OP = 'DELETE' THEN
      FOR r IN SELECT club_id FROM speaker_rotation WHERE member_id = OLD.id LOOP
        PERFORM speaker_rotation_remove(r.club_id, OLD.id, 'deleted');
      END LOOP;
      RETURN OLD;
    END IF;

    v_canceled := NEW.subscription_status = 'canceled'
      AND NEW.billing_exempt IS NOT TRUE
      AND NEW.club_director IS NOT TRUE
      AND NEW.is_admin IS NOT TRUE;
    v_eligible := NEW.is_active IS TRUE AND NEW.current_club_id IS NOT NULL AND NOT v_canceled;

    FOR r IN SELECT club_id FROM speaker_rotation
              WHERE member_id = NEW.id
                AND (NOT v_eligible OR club_id IS DISTINCT FROM NEW.current_club_id) LOOP
      v_reason := CASE
        WHEN NEW.is_active IS NOT TRUE THEN 'removed'
        WHEN v_canceled THEN 'canceled'
        ELSE 'moved'
      END;
      PERFORM speaker_rotation_remove(r.club_id, NEW.id, v_reason);
    END LOOP;

    IF v_eligible AND EXISTS (
      SELECT 1 FROM clubs WHERE id = NEW.current_club_id AND archived_at IS NULL
    ) THEN
      PERFORM speaker_rotation_add(NEW.current_club_id, NEW.id);
    END IF;
    RETURN NEW;
  END;
  $fn$;

  CREATE OR REPLACE TRIGGER speaker_rotation_member_sync
    AFTER INSERT OR UPDATE OF is_active, current_club_id, subscription_status,
      billing_exempt, club_director, is_admin
    ON public.members
    FOR EACH ROW EXECUTE FUNCTION private.speaker_rotation_member_sync();

  CREATE OR REPLACE TRIGGER speaker_rotation_member_delete
    BEFORE DELETE ON public.members
    FOR EACH ROW EXECUTE FUNCTION private.speaker_rotation_member_sync();

  -- Notify the dashboard right away when someone leaves a rotation.
  CREATE OR REPLACE FUNCTION private.speaker_rotation_notify_change()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_secret text;
  BEGIN
    BEGIN
      SELECT decrypted_secret INTO v_secret
        FROM vault.decrypted_secrets WHERE name = 'dashboard_webhook_secret' LIMIT 1;
    EXCEPTION WHEN others THEN
      v_secret := NULL;
    END;
    IF v_secret IS NULL THEN
      RETURN NULL;
    END IF;
    BEGIN
      PERFORM net.http_post(
        url := 'https://app.thinkbiz.solutions/api/webhooks/speaker-rotation',
        body := jsonb_build_object('type', 'INSERT', 'table', 'speaker_rotation_changes',
                                   'record', jsonb_build_object('id', NEW.id)),
        headers := jsonb_build_object('Content-Type', 'application/json',
                                      'x-webhook-secret', v_secret),
        timeout_milliseconds := 5000
      );
    EXCEPTION WHEN others THEN
      RAISE WARNING 'speaker_rotation_notify_change failed: %', sqlerrm;
    END;
    RETURN NULL;
  END;
  $fn$;

  CREATE OR REPLACE TRIGGER speaker_rotation_notify_change
    AFTER INSERT ON public.speaker_rotation_changes
    FOR EACH ROW EXECUTE FUNCTION private.speaker_rotation_notify_change();

  -- 5. Seed every open club ------------------------------------------------------
  -- Starting order: longest-standing members first (member_since, then the
  -- date their record was created, then name). Directors can reorder.
  INSERT INTO public.speaker_rotation_settings (club_id, start_date)
  SELECT c.id, private.speaker_rotation_next_meeting(c.id, private.speaker_rotation_today())
    FROM public.clubs c
   WHERE c.archived_at IS NULL
  ON CONFLICT (club_id) DO NOTHING;

  INSERT INTO public.speaker_rotation (club_id, member_id, position)
  SELECT m.current_club_id, m.id,
         (row_number() OVER (
            PARTITION BY m.current_club_id
            ORDER BY COALESCE(m.member_since, m.created_at::date), m.last_name, m.first_name, m.id
         ) - 1)::integer
    FROM public.members m
    JOIN public.clubs c ON c.id = m.current_club_id AND c.archived_at IS NULL
   WHERE m.is_active IS TRUE
     AND NOT (m.subscription_status = 'canceled'
              AND m.billing_exempt IS NOT TRUE
              AND m.club_director IS NOT TRUE
              AND m.is_admin IS NOT TRUE)
     AND NOT EXISTS (SELECT 1 FROM public.speaker_rotation r WHERE r.club_id = m.current_club_id);
END;
$mig$;
