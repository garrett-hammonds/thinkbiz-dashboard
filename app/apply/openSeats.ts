'use server';

import { createAdminClient } from '@/utils/supabase/admin';

export interface OpenSeatOption {
  id: string;
  industry: string;
}

// The open industry seats of a club, for the /apply seat picker. Only open
// seats are listed, so an applicant can never ask for a seat someone holds.
//
// Runs on the service-role client because anon can only read seats of public
// clubs (club_seats RLS), and applicants can also apply to private clubs. It
// returns nothing but the seat id and industry name of open seats in a
// non-archived, non-demo club, so no member data leaves the server.
export async function getOpenSeats(clubId: string): Promise<OpenSeatOption[]> {
  const id = (clubId || '').trim();
  if (!id) return [];

  const admin = createAdminClient();

  // '*' so this still works before the is_demo column exists.
  const { data: club } = await admin
    .from('clubs')
    .select('*')
    .eq('id', id)
    .is('archived_at', null)
    .maybeSingle();
  // The App Store review club takes no applications.
  if (!club || club.is_demo) return [];

  const { data: seats, error } = await admin
    .from('club_seats')
    .select('id, industry')
    .eq('club_id', id)
    .eq('status', 'open')
    .is('member_id', null)
    .order('industry', { ascending: true });
  if (error) {
    // Fail closed: an empty list would read as "this club has no open seats"
    // and let the application through without a seat.
    console.error('[getOpenSeats] failed:', error);
    throw new Error('Could not load open seats.');
  }

  // "Other" last, so the real industries read as the list.
  return (seats ?? [])
    .filter((s) => s.industry)
    .map((s) => ({ id: s.id as string, industry: s.industry as string }))
    .sort((a, b) => {
      const ao = a.industry === 'Other' ? 1 : 0;
      const bo = b.industry === 'Other' ? 1 : 0;
      return ao - bo || a.industry.localeCompare(b.industry);
    });
}
