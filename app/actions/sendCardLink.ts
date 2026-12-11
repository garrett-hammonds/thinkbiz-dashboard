'use server';

import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { sendEmail } from '@/lib/email/client';
import { cardLinkEmail } from '@/lib/email/templates';
import { cardLinkUrl, membershipPriceLabel } from '@/lib/stripe/applicationCard';

// Emails an applicant the link to save their card (Stripe setup mode, no
// charge). For applicants who applied in the phone app and lost the email, or
// who left Stripe before saving a card. Directors (own club) and admins only.
export async function sendCardLink(applicationId: string): Promise<{ success: boolean; message?: string }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, message: 'Unauthorized' };

    const member = await getMemberForUser(supabase, user);
    if (!member || (!member.is_admin && !member.club_director)) {
      return { success: false, message: 'Unauthorized' };
    }

    const admin = createAdminClient();
    const { data: application } = await admin
      .from('pending_applications')
      .select('id, first_name, email, club_id, status, card_saved_at, clubs(name, display_name)')
      .eq('id', applicationId)
      .maybeSingle();
    if (!application || application.status !== 'pending' || !application.email) {
      return { success: false, message: 'Application not found.' };
    }
    if (!member.is_admin && application.club_id !== member.current_club_id) {
      return { success: false, message: 'You can only manage applications for your own club.' };
    }
    if (application.card_saved_at) {
      return { success: false, message: 'They already have a card on file.' };
    }

    const url = cardLinkUrl(application.id);
    if (!url) return { success: false, message: 'Billing is not set up, so there is no card to save.' };

    const club = application.clubs as unknown as { name: string | null; display_name: string | null } | null;
    const sent = await sendEmail({
      to: application.email,
      ...cardLinkEmail({
        firstName: application.first_name ?? undefined,
        clubName: club?.display_name || club?.name || undefined,
        priceLabel: (await membershipPriceLabel()) ?? undefined,
        url,
      }),
    });
    return sent
      ? { success: true, message: `Card link sent to ${application.email}.` }
      : { success: false, message: 'The email could not be sent. Please try again.' };
  } catch (err) {
    console.error('[sendCardLink] failed:', err);
    return { success: false, message: 'An unexpected error occurred.' };
  }
}
