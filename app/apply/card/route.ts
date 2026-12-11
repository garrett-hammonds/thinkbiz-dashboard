import { NextResponse } from 'next/server';
import { createCardSetupCheckout, verifyCardLinkToken } from '@/lib/stripe/applicationCard';

export const dynamic = 'force-dynamic';

// The applicant's "save your card" link: /apply/card?app=<id>&t=<token>.
// The /apply form sends web applicants here right after they submit, and the
// card-link email (for applicants who applied in the phone app, or who left
// Checkout early) points here too. It opens a Stripe Checkout in setup mode,
// which saves the card and charges nothing. See lib/stripe/applicationCard.ts.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const applicationId = url.searchParams.get('app') ?? '';
  const token = url.searchParams.get('t');
  const back = (card: string) => NextResponse.redirect(new URL(`/apply?card=${card}`, request.url), 303);

  if (!applicationId || !verifyCardLinkToken(applicationId, token)) {
    return back('invalid');
  }

  const result = await createCardSetupCheckout(applicationId);
  if (result.url) return NextResponse.redirect(result.url, 303);
  if (result.error === 'not_pending' || result.error === 'not_found') return back('closed');
  if (result.error === 'billing_disabled') return back('saved');
  return back('error');
}
