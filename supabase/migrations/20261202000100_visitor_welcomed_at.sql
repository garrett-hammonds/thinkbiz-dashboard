-- visitors.welcomed_at: when the visitor welcome email went out.
--
-- The welcome email can now be triggered from two places that may both fire
-- for the same row:
--   * the public check-in action (app/visit/[clubId]/submitVisitor.ts), and
--   * the Supabase Database Webhook on visitors INSERT
--     (app/api/webhooks/visitor-created), which covers rows written by any
--     other path, such as a pre-registration form inserting directly.
-- The dispatcher (lib/notifications/visitor.ts) claims a row atomically with
-- UPDATE ... WHERE welcomed_at IS NULL, so each visitor is emailed once.
--
-- Existing rows with an email were already welcomed by the in-app action, so
-- they are backfilled to keep the column honest.
--
-- The to_regclass guard mirrors the other migrations: Supabase preview branches
-- spin up without the baseline schema, so this must no-op there.

DO $mig$
BEGIN
  IF to_regclass('public.visitors') IS NULL THEN
    RAISE NOTICE 'visitor welcomed_at migration skipped: visitors not present';
    RETURN;
  END IF;

  ALTER TABLE visitors ADD COLUMN IF NOT EXISTS welcomed_at timestamptz;

  UPDATE visitors
     SET welcomed_at = created_at
   WHERE welcomed_at IS NULL
     AND email IS NOT NULL;

  -- Supports the "already welcomed this address recently" check.
  CREATE INDEX IF NOT EXISTS visitors_email_welcomed_idx
    ON visitors (lower(email), welcomed_at DESC)
    WHERE email IS NOT NULL;
END;
$mig$;
