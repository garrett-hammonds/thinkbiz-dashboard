import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { sendEmail } from '@/lib/email/client';
import { profileCompletionEmail } from '@/lib/email/templates';
import { profileGaps } from '@/lib/profile/completeness';

// One-time profile completion email, 3 days after a new member sets their
// password. members.app_email_sent_at is stamped at that moment by
// lib/notifications/memberApp.ts, so it doubles as "joined at" here.
//
// Each row is claimed atomically (profile_email_sent_at IS NULL -> now())
// before anything is sent, so overlapping cron runs never double-send. A
// member whose profile is complete and who already has the app is claimed
// and skipped: they never get this email.
//
// "Has the app" = opened the native app while signed in (app_last_seen_at)
// or has a native push token. Neither is perfect: someone who installed the
// app but never signed in counts as not having it, which is the right nudge.

export const PROFILE_NUDGE_DELAY_DAYS = 3;
// Members who joined long ago but were never stamped (should not happen after
// the backfill) are left alone rather than surprised with a "new member" email.
const MAX_AGE_DAYS = 30;

const MEMBER_FIELDS =
  'id, first_name, email, member_headshot, company_name, title, bio, core_skills, website_url, linkedin_url, booking_calendar_url, google_review_url, profile_completed_at, app_last_seen_at';

export interface ProfileNudgeResult {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
}

export async function sendDueProfileNudges(now = new Date()): Promise<ProfileNudgeResult> {
  const admin = createAdminClient();
  const day = 24 * 60 * 60 * 1000;
  const dueBefore = new Date(now.getTime() - PROFILE_NUDGE_DELAY_DAYS * day).toISOString();
  const notOlderThan = new Date(now.getTime() - MAX_AGE_DAYS * day).toISOString();

  const { data: due, error } = await admin
    .from('members')
    .select('id')
    .eq('is_active', true)
    .is('profile_email_sent_at', null)
    .not('auth_user_id', 'is', null)
    .lte('app_email_sent_at', dueBefore)
    .gte('app_email_sent_at', notOlderThan);
  if (error) throw error;

  const result: ProfileNudgeResult = { considered: due?.length ?? 0, sent: 0, skipped: 0, failed: 0 };
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://app.thinkbiz.solutions';

  for (const { id } of due ?? []) {
    try {
      const { data: claimed } = await admin
        .from('members')
        .update({ profile_email_sent_at: now.toISOString() })
        .eq('id', id)
        .is('profile_email_sent_at', null)
        .select(MEMBER_FIELDS)
        .limit(1);
      const member = claimed?.[0];
      if (!member) continue; // another run got it

      const { count: tokenCount } = await admin
        .from('native_push_tokens')
        .select('id', { count: 'exact', head: true })
        .eq('member_id', id);
      const hasApp = !!member.app_last_seen_at || (tokenCount ?? 0) > 0;
      const gaps = profileGaps(member);

      if (!member.email || (gaps.length === 0 && hasApp)) {
        result.skipped++;
        continue;
      }

      await sendEmail({
        to: member.email,
        ...profileCompletionEmail({
          firstName: member.first_name ?? undefined,
          gaps,
          hasApp,
          profileUrl: gaps.length ? `${siteUrl}/profile` : `${siteUrl}/dashboard`,
        }),
      });
      result.sent++;
    } catch (err) {
      result.failed++;
      console.error('[profileNudge] send failed for member', id, err);
    }
  }
  return result;
}
