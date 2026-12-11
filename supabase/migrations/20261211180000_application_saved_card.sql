-- Save the applicant's card at /apply and charge it only on approval.
--
-- /apply now ends with a Stripe Checkout in setup mode: Stripe saves the card
-- on a new customer and charges nothing. These columns record that, so the
-- Applications page can show "Card on file", and approveApplication can start
-- the membership subscription on the saved card. Denying an application
-- deletes the Stripe customer (and its saved card), so nothing is refunded.
--
-- No card numbers are stored here: the card lives only in Stripe. Brand and
-- last 4 are what Stripe shows on any receipt.
--
-- The to_regclass guard mirrors the other migrations so this no-ops on
-- Supabase preview branches without the baseline schema, and is safe to replay.

DO $mig$
BEGIN
  IF to_regclass('public.pending_applications') IS NULL THEN
    RAISE NOTICE 'application_saved_card migration skipped: baseline schema not present';
    RETURN;
  END IF;

  ALTER TABLE public.pending_applications
    ADD COLUMN IF NOT EXISTS stripe_customer_id text,
    ADD COLUMN IF NOT EXISTS stripe_payment_method_id text,
    ADD COLUMN IF NOT EXISTS card_brand text,
    ADD COLUMN IF NOT EXISTS card_last4 text,
    ADD COLUMN IF NOT EXISTS card_saved_at timestamptz;

  COMMENT ON COLUMN public.pending_applications.stripe_customer_id IS
    'Stripe customer created for the applicant''s card at /apply. Becomes the member''s customer on approval; deleted on deny.';
  COMMENT ON COLUMN public.pending_applications.stripe_payment_method_id IS
    'Card saved at /apply (Checkout setup mode). The membership subscription starts on it when the application is approved.';
  COMMENT ON COLUMN public.pending_applications.card_saved_at IS
    'When the applicant saved a card. Null means no card on file yet.';
END;
$mig$;
