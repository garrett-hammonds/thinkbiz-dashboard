import 'server-only';
import { type SupabaseClient } from '@supabase/supabase-js';
import { buildOnboardingLink } from '@/utils/supabase/authLinks';
import { findAuthUserByEmail } from '@/utils/supabase/authUsers';
import { sendEmail } from '@/lib/email/client';
import { signInLinkEmail } from '@/lib/email/templates';

export type SignInLinkResult = 'sent' | 'no_account' | 'failed';

// Emails a fresh one-time sign-in link to a member whose earlier link expired
// or was already used. Used by /auth/link-expired, so nobody has to go through
// "Forgot password" just to get in for the first time.
//
// A member who has never set a password (members.app_email_sent_at is stamped
// when they do, see lib/notifications/memberApp.ts) is sent to
// /update-password to finish setting up. Everyone else lands on the dashboard,
// signed in. An email with no member and no auth account gets nothing; the
// caller shows the same confirmation either way so the form can't be used to
// probe which emails exist.
export async function sendFreshSignInLink(admin: SupabaseClient, email: string): Promise<SignInLinkResult> {
  const address = email.trim();
  if (!address) return 'no_account';

  const { data: rows } = await admin
    .from('members')
    .select('id, first_name, app_email_sent_at, is_active')
    .ilike('email', address)
    .order('is_active', { ascending: false })
    .limit(1);
  const member = rows?.[0] ?? null;

  if (!member) {
    const authUser = await findAuthUserByEmail(admin, address);
    if (!authUser) return 'no_account';
  }

  const firstTime = !!member && !member.app_email_sent_at;
  const link = await buildOnboardingLink(admin, address, firstTime ? '/update-password' : '/dashboard');
  if (!link) return 'failed';

  const sent = await sendEmail({
    to: address,
    ...signInLinkEmail({ firstName: member?.first_name ?? undefined, url: link.url, firstTime }),
  });
  return sent ? 'sent' : 'failed';
}
