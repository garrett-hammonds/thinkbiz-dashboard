-- Hide the App Store demo club from everyone but its own members.
--
-- Director request (2026-12-16): the app's chat list and the /apply club
-- picker should show only the real, active clubs. The demo club exists so
-- Apple's reviewers have a working club to log in to, so it must stay live
-- (not archived), but:
--
--   * a new applicant picked it on /apply, because the picker lists every
--     non-archived club;
--   * admins see every club chat, so its chat showed in their chat list and
--     unread badge.
--
-- 1. clubs.is_demo flags it. /apply leaves demo clubs out of the picker and
--    refuses them on submit (app code, same PR).
-- 2. Chat: a demo club's chat is visible only to members of that club. The
--    admin "see every club chat" rule skips demo clubs. Same three places as
--    20261215000100_archive_chat_with_club.sql: the channel list policy,
--    unread counts, and message access.
--
-- The to_regclass guard mirrors the other migrations: Supabase preview
-- branches spin up without the baseline schema, so this must no-op there.

DO $mig$
BEGIN
  IF to_regclass('public.clubs') IS NULL OR to_regclass('public.chat_channels') IS NULL THEN
    RAISE NOTICE 'hide_demo_club migration skipped: schema not present';
    RETURN;
  END IF;

  ALTER TABLE clubs ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

  -- The App Store review club (slug demo_club).
  UPDATE clubs SET is_demo = true
   WHERE id = 'd5f91259-f83a-4608-affe-be1d3487487f'
     AND NOT is_demo;

  ------------------------------------------------------------------
  -- 2. Chat
  ------------------------------------------------------------------

  -- Admins see every club's chat except demo clubs (unless it is their own
  -- club, which the plain club rule already covers).
  CREATE OR REPLACE FUNCTION chat_admin_sees_club(club uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT chat_is_admin()
       AND NOT COALESCE((SELECT is_demo FROM clubs WHERE id = club), false);
  $fn$;

  -- Same as 20261215000100, with chat_is_admin() -> chat_admin_sees_club().
  DROP POLICY IF EXISTS chat_channels_select ON chat_channels;
  CREATE POLICY chat_channels_select ON chat_channels FOR SELECT TO authenticated
    USING (
      chat_member_id() IS NOT NULL
      AND archived_at IS NULL
      AND (
        (is_dm AND chat_is_dm_participant(id))
        OR (NOT is_dm AND (club_id IS NULL OR club_id = chat_member_club() OR chat_admin_sees_club(club_id)))
      )
    );

  CREATE OR REPLACE FUNCTION chat_unread_counts()
  RETURNS TABLE (channel_id uuid, unread bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT c.id, count(m.id)
    FROM chat_channels c
    LEFT JOIN chat_channel_members cm
      ON cm.channel_id = c.id AND cm.member_id = chat_member_id()
    JOIN chat_messages m
      ON m.channel_id = c.id
     AND m.created_at > COALESCE(cm.last_read_at, '-infinity'::timestamptz)
     AND m.member_id <> chat_member_id()
     AND NOT EXISTS (
       SELECT 1 FROM member_dm_blocks b
       WHERE b.blocker_id = chat_member_id() AND b.blocked_id = m.member_id
     )
    WHERE c.archived_at IS NULL
      AND (
        (cm.member_id IS NOT NULL AND (c.is_dm OR c.club_id IS NULL OR c.club_id = chat_member_club() OR chat_admin_sees_club(c.club_id)))
        OR (NOT c.is_dm AND (c.club_id = chat_member_club() OR chat_admin_sees_club(c.club_id)))
      )
    GROUP BY c.id;
  $fn$;

  CREATE OR REPLACE FUNCTION chat_can_access_channel(ch uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT EXISTS (
      SELECT 1 FROM chat_channels c
      WHERE c.id = ch
        AND c.archived_at IS NULL
        AND (
          (c.is_dm AND chat_is_dm_participant(ch))
          OR (NOT c.is_dm AND (
            (c.club_id IS NULL AND chat_is_admin())
            OR (c.club_id IS NOT NULL AND chat_admin_sees_club(c.club_id))
            OR (c.club_id IS NOT NULL AND c.club_id = chat_member_club())
            OR (c.club_id IS NULL AND chat_is_dm_participant(ch))
          ))
        )
    );
  $fn$;

END;
$mig$;
