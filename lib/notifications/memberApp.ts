import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { sendEmail } from '@/lib/email/client';
import { memberAppOnboardingEmail } from '@/lib/email/templates';

// Sends the mobile app onboarding email once per member, right after they set
// their first password. The update-password page also handles resets, so the
// member row is claimed atomically (app_email_sent_at IS NULL -> now()) and the
// email only goes out if this call won the claim. Existing members were
// backfilled by the migration, so a reset never re-sends it.
//
// Best-effort: never throws, so a mail or database hiccup cannot block a
// member from getting into the app.
export async function sendMemberAppOnboardingEmail(authUserId: string): Promise<void> {
  if (!authUserId) return;
  try {
    const admin = createAdminClient();
    const { data: claimed } = await admin
      .from('members')
      .update({ app_email_sent_at: new Date().toISOString() })
      .eq('auth_user_id', authUserId)
      .is('app_email_sent_at', null)
      .select('id, first_name, email')
      .limit(1);

    const member = claimed?.[0];
    if (!member?.email) return;

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://app.thinkbiz.solutions';
    await sendEmail({
      to: member.email,
      ...memberAppOnboardingEmail({
        firstName: member.first_name ?? undefined,
        dashboardUrl: `${siteUrl}/dashboard`,
        webUrl: siteUrl,
      }),
    });
  } catch (err) {
    console.error('[memberApp] onboarding email failed:', err);
  }
}
