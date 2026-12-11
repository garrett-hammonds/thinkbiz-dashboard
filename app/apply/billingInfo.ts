'use server';

import { isBillingEnabled } from '@/lib/stripe/client';
import { membershipPriceLabel } from '@/lib/stripe/applicationCard';

export interface ApplyBillingInfo {
  // True when /apply ends with saving a card (Stripe is configured).
  cardStep: boolean;
  // e.g. "$40 per month", or null when Stripe could not be read.
  priceLabel: string | null;
}

// What the /apply form tells web applicants about dues before they submit.
export async function getApplyBillingInfo(): Promise<ApplyBillingInfo> {
  if (!isBillingEnabled()) return { cardStep: false, priceLabel: null };
  return { cardStep: true, priceLabel: await membershipPriceLabel() };
}
