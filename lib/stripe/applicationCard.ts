import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import type Stripe from 'stripe';
import { createAdminClient } from '@/utils/supabase/admin';
import { getStripe, getMembershipPriceId, isBillingEnabled } from '@/lib/stripe/client';
import { applySubscriptionToMember } from '@/lib/stripe/sync';

// Card on file for membership applications.
//
// /apply ends with a Stripe Checkout in *setup* mode: Stripe saves the
// applicant's card on a new customer and charges nothing. The application row
// records the customer and card (pending_applications.stripe_customer_id etc).
//   - Approve: startMembershipForApplication() starts the monthly membership
//     subscription on that card, so dues begin on the approval date.
//   - Deny: deleteApplicationCustomer() deletes the Stripe customer and its
//     saved card. Nothing was charged, so nothing is refunded.
//
// Inside the iOS / Android app the apply form never asks for a card (App Store
// 3.1.1: the app sells nothing). Those applicants get the card link by email
// instead (see cardLinkEmail), which opens Checkout in the browser.

const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

// ─── Signed card links ──────────────────────────────────────────────────────
// /apply/card?app=<id>&t=<token> is public (applicants have no account), so the
// token proves the link came from us. It is an HMAC of the application id keyed
// on the Stripe secret, so no token is stored and none is readable from the
// table by other signed-in users.

function cardTokenKey(): string | null {
  const secret = process.env.STRIPE_SECRET_KEY;
  return secret ? `application-card:${secret}` : null;
}

export function cardLinkToken(applicationId: string): string | null {
  const key = cardTokenKey();
  if (!key) return null;
  return createHmac('sha256', key).update(applicationId).digest('base64url').slice(0, 32);
}

export function verifyCardLinkToken(applicationId: string, token: string | null | undefined): boolean {
  const expected = cardLinkToken(applicationId);
  if (!expected || !token || token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

export function cardLinkPath(applicationId: string): string | null {
  const token = cardLinkToken(applicationId);
  return token ? `/apply/card?app=${encodeURIComponent(applicationId)}&t=${token}` : null;
}

export function cardLinkUrl(applicationId: string): string | null {
  const path = cardLinkPath(applicationId);
  return path ? `${siteUrl()}${path}` : null;
}

// "$40 per month", read from the membership price in Stripe. Null when it
// cannot be read, so callers fall back to wording without the amount.
export async function membershipPriceLabel(): Promise<string | null> {
  const stripe = getStripe();
  const priceId = getMembershipPriceId();
  if (!stripe || !priceId) return null;
  try {
    const price = await stripe.prices.retrieve(priceId);
    if (price.unit_amount == null) return null;
    const amount = (price.unit_amount / 100).toLocaleString('en-US', {
      style: 'currency',
      currency: (price.currency || 'usd').toUpperCase(),
      minimumFractionDigits: price.unit_amount % 100 === 0 ? 0 : 2,
    });
    const interval = price.recurring?.interval;
    return interval ? `${amount} per ${interval}` : amount;
  } catch (err) {
    console.error('[applicationCard] price lookup failed:', err);
    return null;
  }
}

// ─── Saving the card ────────────────────────────────────────────────────────

interface ApplicationForCard {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  status: string | null;
  stripe_customer_id: string | null;
}

// Creates the hosted Checkout (setup mode) for an application and returns its
// URL. Reuses the application's Stripe customer on retries so a second try
// never makes a second customer.
export async function createCardSetupCheckout(applicationId: string): Promise<{ url?: string; error?: string }> {
  const stripe = getStripe();
  if (!stripe || !isBillingEnabled()) return { error: 'billing_disabled' };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('pending_applications')
    .select('id, first_name, last_name, email, status, stripe_customer_id')
    .eq('id', applicationId)
    .maybeSingle();
  const application = data as ApplicationForCard | null;
  if (error) return { error: 'db_error' };
  if (!application) return { error: 'not_found' };
  if (application.status !== 'pending') return { error: 'not_pending' };

  try {
    let customerId = application.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: application.email ?? undefined,
          name: `${application.first_name ?? ''} ${application.last_name ?? ''}`.trim() || undefined,
          metadata: { application_id: application.id },
        },
        // A double click or email-scanner prefetch must not make two customers.
        { idempotencyKey: `application-${application.id}-customer` },
      );
      customerId = customer.id;
      await admin.from('pending_applications').update({ stripe_customer_id: customerId }).eq('id', application.id);
    }

    const price = await membershipPriceLabel();
    const backToCard = cardLinkPath(application.id) ?? '/apply';
    const session = await stripe.checkout.sessions.create({
      mode: 'setup',
      customer: customerId,
      currency: 'usd',
      payment_method_types: ['card'],
      client_reference_id: application.id,
      metadata: { application_id: application.id },
      setup_intent_data: { metadata: { application_id: application.id } },
      success_url: `${siteUrl()}/apply/card/done?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl()}/apply?card=skipped&next=${encodeURIComponent(backToCard)}`,
      custom_text: {
        submit: {
          message: price
            ? `You will not be charged today. If your application is approved, your ${price} membership starts that day. You can cancel at any time.`
            : 'You will not be charged today. If your application is approved, your membership starts that day. You can cancel at any time.',
        },
      },
    });
    return session.url ? { url: session.url } : { error: 'no_url' };
  } catch (err) {
    console.error('[applicationCard] createCardSetupCheckout failed:', err);
    return { error: 'stripe_error' };
  }
}

// Records the card from a completed setup-mode Checkout on its application.
// Called from the /apply/card/done redirect and from the Stripe webhook, so it
// is safe to run twice. Returns true when a card was saved.
export async function saveCardFromSetupSession(session: Stripe.Checkout.Session): Promise<boolean> {
  const stripe = getStripe();
  const applicationId = session.metadata?.application_id;
  if (!stripe || session.mode !== 'setup' || !applicationId || session.status !== 'complete') return false;

  const setupIntentId = typeof session.setup_intent === 'string' ? session.setup_intent : session.setup_intent?.id;
  if (!setupIntentId) return false;

  try {
    const setupIntent = await stripe.setupIntents.retrieve(setupIntentId, { expand: ['payment_method'] });
    const pm = setupIntent.payment_method;
    if (!pm || typeof pm === 'string') return false;
    const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
    if (!customerId) return false;

    // Make it the customer's default so the membership invoice uses it.
    await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: pm.id } });

    const { error } = await createAdminClient()
      .from('pending_applications')
      .update({
        stripe_customer_id: customerId,
        stripe_payment_method_id: pm.id,
        card_brand: pm.card?.brand ?? null,
        card_last4: pm.card?.last4 ?? null,
        card_saved_at: new Date().toISOString(),
      })
      .eq('id', applicationId)
      .eq('status', 'pending');
    if (error) {
      console.error('[applicationCard] saving card on application failed:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[applicationCard] saveCardFromSetupSession failed:', err);
    return false;
  }
}

// ─── Approve / deny ─────────────────────────────────────────────────────────

export interface ApplicationBilling {
  id: string;
  stripe_customer_id?: string | null;
  stripe_payment_method_id?: string | null;
}

export interface MemberBilling {
  id: string;
  subscription_status?: string | null;
  is_admin?: boolean | null;
  club_director?: boolean | null;
  billing_exempt?: boolean | null;
}

// Starts the membership subscription on the card saved at /apply. Returns a
// note for the approver when it could not, or null when it worked (or there
// was nothing to do). Never throws: approval must not fail over billing.
export async function startMembershipForApplication(
  application: ApplicationBilling,
  member: MemberBilling,
): Promise<string | null> {
  const stripe = getStripe();
  const priceId = getMembershipPriceId();
  if (!stripe || !priceId || !isBillingEnabled()) return null;

  // Already paying (a returning member) or never billed: leave Stripe alone.
  if (member.is_admin || member.club_director || member.billing_exempt) return null;
  if (member.subscription_status === 'active' || member.subscription_status === 'trialing') return null;

  const customerId = application.stripe_customer_id;
  const paymentMethodId = application.stripe_payment_method_id;
  if (!customerId || !paymentMethodId) {
    return 'They did not save a card when they applied, so they will be asked to start their membership when they first sign in.';
  }

  const admin = createAdminClient();
  try {
    // The applicant's customer becomes the member's customer, so the webhook,
    // the billing portal and future renewals all find them.
    await admin.from('members').update({ stripe_customer_id: customerId }).eq('id', member.id);
    await stripe.customers.update(customerId, {
      metadata: { member_id: member.id, application_id: application.id },
      invoice_settings: { default_payment_method: paymentMethodId },
    });

    const subscription = await stripe.subscriptions.create(
      {
        customer: customerId,
        items: [{ price: priceId }],
        default_payment_method: paymentMethodId,
        off_session: true,
        // Charge the first month now. If the card is declined, Stripe makes
        // no subscription at all, and the member gets the normal "start your
        // membership" page when they sign in.
        payment_behavior: 'error_if_incomplete',
        metadata: { member_id: member.id, application_id: application.id },
      },
      // Approving twice (double click, retry) never charges twice.
      { idempotencyKey: `application-${application.id}-membership` },
    );

    // Write the status now rather than wait for the webhook, so the member
    // joins the presenter rotation and clears the paywall straight away.
    await applySubscriptionToMember(admin, member.id, subscription);
    return null;
  } catch (err) {
    console.error('[applicationCard] starting membership failed:', err);
    const declined = (err as { type?: string })?.type === 'StripeCardError';
    return declined
      ? 'Approved, but their card was declined. They will be asked to update it and start their membership when they first sign in.'
      : 'Approved, but their membership could not be started on the card they saved. They will be asked to start it when they first sign in.';
  }
}

// Deletes the Stripe customer (and its saved card) made for a denied
// application. Skipped if a member already uses that customer. Best-effort.
export async function deleteApplicationCustomer(customerId: string | null | undefined): Promise<void> {
  const stripe = getStripe();
  if (!stripe || !customerId) return;
  try {
    const { data: member } = await createAdminClient()
      .from('members')
      .select('id')
      .eq('stripe_customer_id', customerId)
      .maybeSingle();
    if (member) return;
    await stripe.customers.del(customerId);
  } catch (err) {
    console.error('[applicationCard] deleting applicant customer failed:', err);
  }
}
