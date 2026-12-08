import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { buildOnboardingLink } from '@/utils/supabase/authLinks';
import { sendEmail } from '@/lib/email/client';
import { inviteReminderEmail } from '@/lib/email/templates';

// One automatic reminder, with a fresh sign-in link, for members who were
// approved or invited but never set a password. The first link expires after a
// day, so without this a member who missed that email (spam folder, busy week)
// was stuck until a director pressed "Resend invite".
//
// "Never set a password" = members.app_email_sent_at is still NULL; it is
// stamped when the member sets their password (lib/notifications/memberApp.ts).
// Each row is claimed atomically (invite_reminder_sent_at IS NULL -> now())
// before anything is sent, so overlapping cron runs never double-send.

export const INVITE_REMINDER_DELAY_DAYS = 2;
// Older records that never signed in are left alone rather than surprised with
// a "your membership is ready" email long after the fact.
const MAX_AGE_DAYS = 30;

export interface InviteReminderResult {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
}

export async function sendDueInviteReminders(now = new Date()): Promise<InviteReminderResult> {
  const admin = createAdminClient();
  const day = 24 * 60 * 60 * 1000;
  const dueBefore = new Date(now.getTime() - INVITE_REMINDER_DELAY_DAYS * day).toISOString();
  const notOlderThan = new Date(now.getTime() - MAX_AGE_DAYS * day).toISOString();

  const { data: due, error } = await admin
    .from('members')
    .select('id')
    .eq('is_active', true)
    .not('email', 'is', null)
    .is('app_email_sent_at', null)
    .is('invite_reminder_sent_at', null)
    .lte('created_at', dueBefore)
    .gte('created_at', notOlderThan);
  if (error) throw error;

  const result: InviteReminderResult = { considered: due?.length ?? 0, sent: 0, skipped: 0, failed: 0 };

  for (const { id } of due ?? []) {
    try {
      const { data: claimed } = await admin
        .from('members')
        .update({ invite_reminder_sent_at: now.toISOString() })
        .eq('id', id)
        .is('invite_reminder_sent_at', null)
        .select('id, first_name, email, auth_user_id, current_club_id')
        .limit(1);
      const member = claimed?.[0];
      if (!member) continue; // another run got it
      if (!member.email) {
        result.skipped++;
        continue;
      }

      // Signed in some other way (magic link) without setting a password: they
      // are not stuck, so leave them be.
      if (member.auth_user_id) {
        const { data: auth } = await admin.auth.admin.getUserById(member.auth_user_id);
        if (auth?.user?.last_sign_in_at) {
          result.skipped++;
          continue;
        }
      }

      let clubName: string | undefined;
      if (member.current_club_id) {
        const { data: club } = await admin
          .from('clubs')
          .select('name, display_name')
          .eq('id', member.current_club_id)
          .maybeSingle();
        clubName = club?.display_name || club?.name || undefined;
      }

      const link = await buildOnboardingLink(admin, member.email, '/update-password');
      if (!link) {
        result.failed++;
        continue;
      }

      const sent = await sendEmail({
        to: member.email,
        ...inviteReminderEmail({ firstName: member.first_name ?? undefined, clubName, url: link.url }),
      });
      if (sent) result.sent++;
      else result.failed++;
    } catch (err) {
      console.error('[inviteReminder] member failed:', id, err);
      result.failed++;
    }
  }

  return result;
}
