-- Let applicants ask for a specific industry seat.
--
-- The /apply form now lists the open seats of the chosen club and stores the
-- pick here. approveApplication assigns that seat to the new member when it is
-- still open, so the member shows on the website (as "Seat Reserved" until
-- they pay) without a director having to seat them by hand on the roster.
--
-- ON DELETE SET NULL: removing a seat never blocks on old applications.
--
-- The to_regclass guard mirrors the other migrations so this no-ops on Supabase
-- preview branches without the baseline schema, and is safe to replay.

DO $mig$
BEGIN
  IF to_regclass('public.pending_applications') IS NULL OR to_regclass('public.club_seats') IS NULL THEN
    RAISE NOTICE 'application_requested_seat migration skipped: baseline schema not present';
    RETURN;
  END IF;

  ALTER TABLE public.pending_applications
    ADD COLUMN IF NOT EXISTS seat_id uuid REFERENCES public.club_seats(id) ON DELETE SET NULL;

  COMMENT ON COLUMN public.pending_applications.seat_id IS
    'Industry seat the applicant asked for. Assigned to them on approval if it is still open.';
END;
$mig$;
