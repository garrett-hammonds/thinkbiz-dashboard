-- One automatic sign-in reminder for members who never set a password.
--
-- Sign-in links expire after a day. A member who missed their approval or
-- invite email was stuck until a director pressed "Resend invite", and an
-- expired link told them to use "Forgot password". The daily cron
-- /api/cron/invite-reminder (lib/notifications/inviteReminder.ts) now sends one
-- fresh link 2 days after a member is added if they still have not set a
-- password. This column records that it went out (or that a director already
-- resent the invite), so it is sent at most once.
--
-- NOTE: applied to production on 2026-12-08 via the Supabase MCP and committed
-- here under the same version (20261208035435) so the repo's migration
-- directory matches the remote migration history.
--
-- No backfill: the cron only looks at members added in the last 30 days.
--
-- The to_regclass guard mirrors the other migrations so this no-ops on Supabase
-- preview branches without the baseline schema, and is safe to replay.

DO $mig$
BEGIN
  IF to_regclass('public.members') IS NULL THEN
    RAISE NOTICE 'invite_reminder migration skipped: baseline schema not present';
    RETURN;
  END IF;

  ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS invite_reminder_sent_at timestamptz;
END;
$mig$;
