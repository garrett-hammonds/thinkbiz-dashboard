'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { getActiveClubId } from '@/utils/activeClub';
import { processSpeakerChange } from '@/lib/notifications/speakers';
import { todayCentral } from '@/lib/speakers/rotation';
import { isPaywallExempt } from '@/utils/membership';

export interface SpeakerActionResult {
  success: boolean;
  message?: string;
}

// Director/admin controls for the featured presenter rotation. The rotation
// tables are service-role only, so the checks below are the only gate:
// directors and admins, for the club they are currently managing.
async function requireManager(): Promise<
  { ok: true; viewerId: string; clubId: string } | { ok: false; message: string }
> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: 'You must be signed in.' };

  const viewer = await getMemberForUser(supabase, user);
  if (!viewer || (!viewer.is_admin && !viewer.club_director)) {
    return { ok: false, message: 'Only directors and admins can change the schedule.' };
  }
  const clubId = await getActiveClubId(viewer);
  if (!clubId) return { ok: false, message: 'Pick a club first.' };
  return { ok: true, viewerId: viewer.id as string, clubId };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Moves a member one place earlier (-1) or later (+1) in the rotation.
export async function moveSpeaker(memberId: string, delta: -1 | 1): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };
  if (delta !== -1 && delta !== 1) return { success: false, message: 'Invalid move.' };

  const { data, error } = await createAdminClient().rpc('speaker_rotation_move', {
    p_club: ctx.clubId,
    p_member: memberId,
    p_delta: delta,
  });
  if (error) {
    console.error('[moveSpeaker] failed:', error);
    return { success: false, message: 'Could not move this presenter. Try again.' };
  }
  revalidatePath('/speakers');
  return data ? { success: true } : { success: false, message: 'That member cannot move that way.' };
}

// Marks a meeting date as "no meeting" (or undoes it). The presenter for that
// date and everyone after them move back one meeting.
export async function setSpeakerSkip(
  meetingDate: string,
  skip: boolean,
  note?: string,
): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };
  if (!DATE_RE.test(meetingDate) || meetingDate < todayCentral()) {
    return { success: false, message: 'Pick an upcoming meeting date.' };
  }

  const { error } = await createAdminClient().rpc('speaker_rotation_set_skip', {
    p_club: ctx.clubId,
    p_date: meetingDate,
    p_skip: skip,
    p_by: ctx.viewerId,
    p_note: (note ?? '').slice(0, 120),
  });
  if (error) {
    console.error('[setSpeakerSkip] failed:', error);
    return { success: false, message: 'Could not update that date. Try again.' };
  }
  revalidatePath('/speakers');
  return { success: true };
}

// Takes a member out of the rotation and keeps them out (automatic sync will
// not add them back). The member who moves into their slot is notified.
export async function excludeSpeaker(memberId: string): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };

  const { data: changeId, error } = await createAdminClient().rpc('speaker_rotation_exclude', {
    p_club: ctx.clubId,
    p_member: memberId,
    p_by: ctx.viewerId,
  });
  if (error) {
    console.error('[excludeSpeaker] failed:', error);
    return { success: false, message: 'Could not update the rotation. Try again.' };
  }
  if (typeof changeId === 'string') {
    await processSpeakerChange(changeId);
  }
  revalidatePath('/speakers');
  return { success: true };
}

// Puts an excluded member back, at the end of the rotation.
export async function includeSpeaker(memberId: string): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };

  const admin = createAdminClient();
  const { data: target } = await admin
    .from('members')
    .select('id, current_club_id, is_active, subscription_status, is_admin, club_director, billing_exempt')
    .eq('id', memberId)
    .maybeSingle();
  if (!target || !target.is_active || target.current_club_id !== ctx.clubId) {
    return { success: false, message: 'That member is not on this club’s roster.' };
  }
  if (target.subscription_status === 'canceled' && !isPaywallExempt(target)) {
    return { success: false, message: 'This member’s membership is canceled, so they cannot present.' };
  }

  const { error } = await admin.rpc('speaker_rotation_include', {
    p_club: ctx.clubId,
    p_member: memberId,
  });
  if (error) {
    console.error('[includeSpeaker] failed:', error);
    return { success: false, message: 'Could not update the rotation. Try again.' };
  }
  revalidatePath('/speakers');
  return { success: true };
}
