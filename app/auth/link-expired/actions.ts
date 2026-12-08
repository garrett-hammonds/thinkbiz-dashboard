'use server';

import { redirect } from 'next/navigation';
import { createAdminClient } from '@/utils/supabase/admin';
import { sendFreshSignInLink } from '@/lib/auth/signInLink';

// "Send me a new link" on /auth/link-expired. Emails a fresh sign-in link and
// shows the same confirmation whether or not the address has an account.
export async function requestNewLink(formData: FormData) {
  const email = ((formData.get('email') as string | null) ?? '').trim();
  if (!email) {
    redirect('/auth/link-expired?error=' + encodeURIComponent('Enter the email address your invitation was sent to.'));
  }

  // NOTE: never call redirect() inside the try block. It throws to work, and the
  // catch would swallow it.
  let failed = false;
  try {
    const result = await sendFreshSignInLink(createAdminClient(), email);
    failed = result === 'failed';
  } catch (err) {
    console.error('[link-expired] requestNewLink failed:', err);
    failed = true;
  }

  if (failed) {
    redirect(
      `/auth/link-expired?email=${encodeURIComponent(email)}&error=` +
        encodeURIComponent('Something went wrong sending your link. Please try again, or contact ThinkBiz Support.'),
    );
  }
  redirect('/auth/link-expired?sent=1');
}
