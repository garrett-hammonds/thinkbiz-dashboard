-- clubs.archived_at: when a club stopped meeting.
--
-- Clubs are never hard-deleted: visitors, chat channels, attendance and
-- club_seats cascade on delete, and weekly_logs/members would lose their club.
-- An archived club drops out of the club pickers (/apply, invite director),
-- the admin club switcher, the directory filters and visitor check-in, while
-- its history stays intact. Archived clubs should also be is_public = false so
-- the marketing site hides them.
--
-- Applied to production 2026-12-04 (Moore Fridays, ch 7, and Thursday
-- Evenings, ch 3, archived the same day). The to_regclass guard mirrors the
-- other migrations so Supabase preview branches without the baseline no-op.

DO $mig$
BEGIN
  IF to_regclass('public.clubs') IS NULL THEN
    RAISE NOTICE 'club archived_at migration skipped: clubs not present';
    RETURN;
  END IF;

  ALTER TABLE clubs ADD COLUMN IF NOT EXISTS archived_at timestamptz;

  COMMENT ON COLUMN clubs.archived_at IS
    'When the club stopped meeting. Archived clubs are hidden from pickers, the directory filters, the admin club switcher and visitor check-in. History stays.';
END;
$mig$;
