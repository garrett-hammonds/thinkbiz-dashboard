import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { sendEmail } from '@/lib/email/client';
import { visitorWelcomeEmail } from '@/lib/email/templates';

// Sends the visitor welcome email (membership intro + invite back) for one
// visitors row. Single source of truth, invoked from two places that may both
// fire for the same row:
//   * app/visit/[clubId]/submitVisitor.ts, right after the public check-in
//     inserts the row, so it works with no out-of-band setup.
//   * app/api/webhooks/visitor-created, the Supabase Database Webhook on
//     visitors INSERT, so rows written any other way (for example a
//     pre-registration form inserting directly) are welcomed too.
//
// It claims the row atomically (welcomed_at IS NULL -> now()) and only sends if
// it won the claim, so the two triggers never double-send. Best-effort: never
// throws, because a failed email must not break whatever inserted the visitor.
const RESEND_WINDOW_HOURS = 24;

export async function dispatchVisitorWelcome(visitorId: string): Promise<void> {
  if (!visitorId) return;

  try {
    const admin = createAdminClient();

    const { data: visitor } = await admin
      .from('visitors')
      .update({ welcomed_at: new Date().toISOString() })
      .eq('id', visitorId)
      .is('welcomed_at', null)
      .not('email', 'is', null)
      .select('id, club_id, first_name, email')
      .maybeSingle();

    if (!visitor?.email) return;

    // The visitors table accepts public inserts, so don't let the same address
    // be emailed over and over by repeat check-ins. One welcome per address per
    // day is plenty.
    const since = new Date(Date.now() - RESEND_WINDOW_HOURS * 3600 * 1000).toISOString();
    const { count } = await admin
      .from('visitors')
      .select('id', { count: 'exact', head: true })
      .ilike('email', visitor.email.replace(/[\\%_]/g, '\\$&'))
      .neq('id', visitor.id)
      .gte('welcomed_at', since);
    if (count && count > 0) return;

    const { data: club } = await admin
      .from('clubs')
      .select('name, display_name')
      .eq('id', visitor.club_id)
      .maybeSingle();

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
    const welcome = visitorWelcomeEmail({
      firstName: visitor.first_name?.trim() || undefined,
      clubName: club?.display_name || club?.name || undefined,
      applyUrl: `${siteUrl}/apply`,
    });
    await sendEmail({ to: visitor.email, ...welcome });
  } catch (err) {
    console.error('[visitor] welcome email dispatch failed:', err);
  }
}
