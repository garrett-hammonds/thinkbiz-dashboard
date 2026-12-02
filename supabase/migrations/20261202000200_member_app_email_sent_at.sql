-- members.app_email_sent_at: when the mobile app onboarding email went out.
--
-- The email is sent once, right after a new member sets their password
-- (app/update-password/actions.ts -> lib/notifications/memberApp.ts). The same
-- page is also used for password resets, so the sender claims the row
-- atomically with UPDATE ... WHERE app_email_sent_at IS NULL and only sends if
-- it won the claim. A reset later never sends it again.
--
-- Members who already have a password are backfilled so that existing members
-- do not get a "welcome" email the next time they reset their password.
-- Approved members who have not set a password yet stay NULL and will get it.
--
-- The to_regclass guard mirrors the other migrations: Supabase preview branches
-- spin up without the baseline schema, so this must no-op there.

DO $mig$
BEGIN
  IF to_regclass('public.members') IS NULL THEN
    RAISE NOTICE 'member app_email_sent_at migration skipped: members not present';
    RETURN;
  END IF;

  ALTER TABLE members ADD COLUMN IF NOT EXISTS app_email_sent_at timestamptz;

  UPDATE members m
     SET app_email_sent_at = now()
    FROM auth.users u
   WHERE m.auth_user_id = u.id
     AND m.app_email_sent_at IS NULL
     AND coalesce(u.encrypted_password, '') <> '';
END;
$mig$;
