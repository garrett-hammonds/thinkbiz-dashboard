-- A canceled membership can't hold a seat, however the seat is assigned.
--
-- trg_members_reopen_seats_on_cancel (20261125165916) frees a member's seat at
-- the moment their subscription becomes 'canceled', and the roster's seat
-- picker (app/actions/seats.ts) refuses canceled members. Nothing stopped a
-- seat being given to an already-canceled member some other way (SQL editor,
-- scripts, imports), and nothing re-checked afterwards, so by 2026-12-07 eight
-- canceled members were back in seats and the website showed them as filled.
--
-- This trigger rejects any insert or update on club_seats that puts a canceled,
-- billable member in a seat. Admins, directors and billing-exempt members are
-- left alone, matching the cancel trigger. Releasing a seat (member_id NULL) is
-- always allowed.
--
-- NOTE: applied to production on 2026-12-07 via the Supabase MCP and committed
-- here under the same version (20261207162056) so the repo's migration
-- directory matches the remote migration history.
--
-- The to_regclass guard mirrors the other migrations so this no-ops on Supabase
-- preview branches without the baseline schema, and is safe to replay.

DO $mig$
BEGIN
  IF to_regclass('public.members') IS NULL
     OR to_regclass('public.club_seats') IS NULL THEN
    RAISE NOTICE 'club_seats_block_canceled_members migration skipped: baseline schema not present';
    RETURN;
  END IF;

  CREATE OR REPLACE FUNCTION public.club_seats_block_canceled_member()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $fn$
  DECLARE
    v_canceled boolean;
  BEGIN
    IF NEW.member_id IS NULL THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.member_id IS NOT DISTINCT FROM OLD.member_id THEN
      RETURN NEW;
    END IF;

    SELECT m.subscription_status = 'canceled'
           AND m.billing_exempt IS NOT TRUE
           AND m.club_director IS NOT TRUE
           AND m.is_admin IS NOT TRUE
      INTO v_canceled
      FROM members m
     WHERE m.id = NEW.member_id;

    IF v_canceled THEN
      RAISE EXCEPTION 'Member % has a canceled membership and cannot hold a seat until they resubscribe', NEW.member_id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $fn$;

  CREATE OR REPLACE TRIGGER club_seats_block_canceled_member
    BEFORE INSERT OR UPDATE OF member_id ON club_seats
    FOR EACH ROW EXECUTE FUNCTION club_seats_block_canceled_member();
END;
$mig$;
