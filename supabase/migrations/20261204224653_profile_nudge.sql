-- Profile completion email + a reliable "has the mobile app" signal.
--
-- members.profile_email_sent_at: when the one-time profile completion email
-- went out (or was skipped because nothing was missing). The daily cron
-- (app/api/cron/profile-nudge) claims rows atomically with
-- UPDATE ... WHERE profile_email_sent_at IS NULL, 3 days after the member set
-- their password (members.app_email_sent_at). Existing members are backfilled
-- so the email only ever goes to members who join from now on.
--
-- members.app_last_seen_at: last time the member opened the iOS / Android app
-- while signed in (set by the native shell through app/actions/appSeen.ts).
-- Push tokens alone under-count installs because they only exist once a member
-- allows notifications, so the email treats either signal as "has the app".
-- Backfilled from native push tokens, the only signal that existed before.

DO $mig$
BEGIN
  IF to_regclass('public.members') IS NULL THEN
    RAISE NOTICE 'profile nudge migration skipped: members not present';
    RETURN;
  END IF;

  ALTER TABLE members ADD COLUMN IF NOT EXISTS profile_email_sent_at timestamptz;
  ALTER TABLE members ADD COLUMN IF NOT EXISTS app_last_seen_at timestamptz;

  UPDATE members
     SET profile_email_sent_at = now()
   WHERE profile_email_sent_at IS NULL
     AND app_email_sent_at IS NOT NULL;

  IF to_regclass('public.native_push_tokens') IS NOT NULL THEN
    UPDATE members m
       SET app_last_seen_at = t.seen
      FROM (
        SELECT member_id, max(coalesce(last_used_at, created_at)) AS seen
          FROM native_push_tokens
         GROUP BY member_id
      ) t
     WHERE t.member_id = m.id
       AND m.app_last_seen_at IS NULL;
  END IF;
END;
$mig$;
