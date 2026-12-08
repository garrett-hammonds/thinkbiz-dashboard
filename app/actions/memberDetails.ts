'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { getActiveClubId } from '@/utils/activeClub';

export interface MemberDetailsResult {
  success: boolean;
  message?: string;
}

const MAX_LABELS = 5;
const MAX_LABEL_LENGTH = 40;

// Cleans director-written leadership labels: trimmed, single-spaced, no
// duplicates (case-insensitive), at most five of 40 characters each.
function cleanLabels(labels: string[]): string[] | { error: string } {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of labels) {
    const label = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!label) continue;
    if (label.length > MAX_LABEL_LENGTH) {
      return { error: `Keep each label under ${MAX_LABEL_LENGTH} characters.` };
    }
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  if (out.length > MAX_LABELS) return { error: `Use at most ${MAX_LABELS} labels.` };
  return out;
}

// Sets a member's leadership labels and "Member since" date. Both are
// privileged columns (members cannot edit them on their own row), so this runs
// on the service-role client: directors for members of the club they manage,
// admins for anyone in the club they have selected.
export async function updateMemberDetails(
  memberId: string,
  input: { labels: string[]; memberSince: string | null },
): Promise<MemberDetailsResult> {
  const targetId = (memberId || '').trim();
  if (!targetId) return { success: false, message: 'Missing member.' };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: 'You must be signed in.' };

  const viewer = await getMemberForUser(supabase, user);
  if (!viewer || (!viewer.is_admin && !viewer.club_director)) {
    return { success: false, message: 'Only directors and admins can edit member details.' };
  }
  const clubId = await getActiveClubId(viewer);
  if (!clubId) return { success: false, message: 'Pick a club first.' };

  const labels = cleanLabels(Array.isArray(input.labels) ? input.labels : []);
  if (!Array.isArray(labels)) return { success: false, message: labels.error };

  let memberSince: string | null = null;
  if (input.memberSince) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.memberSince)) {
      return { success: false, message: 'Enter a valid date.' };
    }
    const d = new Date(`${input.memberSince}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1990 || d.getTime() > Date.now() + 86400000) {
      return { success: false, message: 'Member since must be a past date.' };
    }
    memberSince = input.memberSince;
  }

  const admin = createAdminClient();
  const { data: target } = await admin
    .from('members')
    .select('id, current_club_id, is_active')
    .eq('id', targetId)
    .maybeSingle();
  if (!target || !target.is_active || target.current_club_id !== clubId) {
    return { success: false, message: 'That member is not on this club’s roster.' };
  }

  const { error } = await admin
    .from('members')
    .update({ leadership_labels: labels, member_since: memberSince })
    .eq('id', targetId);
  if (error) {
    console.error('[updateMemberDetails] failed:', error);
    return { success: false, message: 'Could not save. Try again.' };
  }

  revalidatePath('/dashboard/roster');
  revalidatePath(`/directory/${targetId}`);
  return { success: true };
}
