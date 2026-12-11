import { NextResponse } from 'next/server';
import { getStripe } from '@/lib/stripe/client';
import { saveCardFromSetupSession } from '@/lib/stripe/applicationCard';

export const dynamic = 'force-dynamic';

// Where Stripe Checkout (setup mode) returns after the applicant saves a card.
// Records the card on the application right away; the Stripe webhook does the
// same, so the card is still recorded if the applicant closes the tab first.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get('session_id');
  const stripe = getStripe();
  const back = (card: string) => NextResponse.redirect(new URL(`/apply?card=${card}`, request.url), 303);

  if (!stripe || !sessionId) return back('error');

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (await saveCardFromSetupSession(session)) return back('saved');
  } catch (err) {
    console.error('[apply/card/done] could not confirm the setup session:', err);
  }
  // Stripe finished, but we could not confirm it here. The webhook catches up.
  return back('processing');
}
