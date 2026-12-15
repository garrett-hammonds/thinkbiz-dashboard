-- Chat: a club's chat channel is archived together with the club.
--
-- Retiring a club sets clubs.archived_at (never a hard delete, which would
-- cascade away visitors, seats and attendance). Its chat channel stayed live,
-- though: admins see every club channel, so the old clubs' chats kept showing
-- in their chat list and unread badge.
--
-- 1. chat_channels.archived_at. An archived channel is hidden from the chat
--    list (RLS select policy), drops out of unread counts, and refuses new
--    messages. Its messages are kept, so nothing is lost.
-- 2. Trigger on clubs: when a club's archived_at changes, its channel follows.
--    Archiving hides the chat; restoring the club (archived_at back to null)
--    brings the chat back.
-- 3. Backfill: channels of clubs that are already archived are archived now.
--
-- The to_regclass guard mirrors the other migrations: Supabase preview branches
-- spin up without the baseline schema, so this must no-op there.

DO $mig$
BEGIN
  IF to_regclass('public.clubs') IS NULL OR to_regclass('public.chat_channels') IS NULL THEN
    RAISE NOTICE 'archive_chat_with_club migration skipped: chat schema not present';
    RETURN;
  END IF;

  ALTER TABLE chat_channels ADD COLUMN IF NOT EXISTS archived_at timestamptz;

  ------------------------------------------------------------------
  -- 2. Club archive -> channel archive
  ------------------------------------------------------------------

  CREATE OR REPLACE FUNCTION chat_sync_club_channel_archive()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
  BEGIN
    UPDATE chat_channels
       SET archived_at = NEW.archived_at
     WHERE club_id = NEW.id
       AND archived_at IS DISTINCT FROM NEW.archived_at;
    RETURN NEW;
  END;
  $fn$;

  CREATE OR REPLACE TRIGGER chat_sync_club_channel_archive_trg
    AFTER UPDATE OF archived_at ON clubs
    FOR EACH ROW
    WHEN (OLD.archived_at IS DISTINCT FROM NEW.archived_at)
    EXECUTE FUNCTION chat_sync_club_channel_archive();

  ------------------------------------------------------------------
  -- 3. Backfill
  ------------------------------------------------------------------

  UPDATE chat_channels ch
     SET archived_at = cl.archived_at
    FROM clubs cl
   WHERE ch.club_id = cl.id
     AND cl.archived_at IS NOT NULL
     AND ch.archived_at IS NULL;

  ------------------------------------------------------------------
  -- 1. Hide archived channels
  ------------------------------------------------------------------

  -- Same rule as before (20261030000100_chat_club_sync_channel_management.sql),
  -- plus archived_at IS NULL.
  DROP POLICY IF EXISTS chat_channels_select ON chat_channels;
  CREATE POLICY chat_channels_select ON chat_channels FOR SELECT TO authenticated
    USING (
      chat_member_id() IS NOT NULL
      AND archived_at IS NULL
      AND (
        (is_dm AND chat_is_dm_participant(id))
        OR (NOT is_dm AND (club_id IS NULL OR club_id = chat_member_club() OR chat_is_admin()))
      )
    );

  -- Same as 20261007000100_chat_unread_hide_blocked.sql, minus archived channels.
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
        cm.member_id IS NOT NULL
        OR (NOT c.is_dm AND (c.club_id = chat_member_club() OR chat_is_admin()))
      )
    GROUP BY c.id;
  $fn$;

  -- Message and reaction access (read, post, react) goes through
  -- chat_can_access_channel(); same rule as before plus archived_at IS NULL,
  -- so an archived channel's messages can't be read through the API either.
  CREATE OR REPLACE FUNCTION chat_can_access_channel(ch uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT EXISTS (
      SELECT 1 FROM chat_channels c
      WHERE c.id = ch
        AND c.archived_at IS NULL
        AND (
          (c.is_dm AND chat_is_dm_participant(ch))
          OR (NOT c.is_dm AND (
            chat_is_admin()
            OR (c.club_id IS NOT NULL AND c.club_id = chat_member_club())
            OR (c.club_id IS NULL AND chat_is_dm_participant(ch))
          ))
        )
    );
  $fn$;

  -- No new messages in an archived channel, from any client (service role
  -- included, which RLS does not cover).
  CREATE OR REPLACE FUNCTION chat_block_archived_channel_post()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
  BEGIN
    IF EXISTS (SELECT 1 FROM chat_channels WHERE id = NEW.channel_id AND archived_at IS NOT NULL) THEN
      RAISE EXCEPTION 'This chat has been archived' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $fn$;

  CREATE OR REPLACE TRIGGER chat_block_archived_channel_post_trg
    BEFORE INSERT ON chat_messages
    FOR EACH ROW EXECUTE FUNCTION chat_block_archived_channel_post();

END;
$mig$;
