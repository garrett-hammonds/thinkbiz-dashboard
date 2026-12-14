'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { getActiveClubId } from '@/utils/activeClub';
import {
  notifySpeakerDateTrade,
  processSpeakerChange,
  syncCurrentSpeakerReminder,
} from '@/lib/notifications/speakers';
import { addDays, fetchScheduleRows, todayCentral } from '@/lib/speakers/rotation';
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// If the change moved this week's presenter after their reminder went out,
// tell the new and old presenter. Never fails the director's action.
async function afterOrderChange(clubId: string): Promise<string[]> {
  try {
    return await syncCurrentSpeakerReminder(clubId);
  } catch (err) {
    console.error('[speakers] reminder sync failed:', err);
    return [];
  }
}

// Puts `memberId` on `meetingDate`. The member who had that date takes
// memberId's next date, so both still present once. Both are notified.
export async function swapSpeakerDate(meetingDate: string, memberId: string): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };
  if (!DATE_RE.test(meetingDate) || meetingDate < todayCentral()) {
    return { success: false, message: 'Pick an upcoming meeting date.' };
  }
  if (!UUID_RE.test(memberId)) return { success: false, message: 'Pick a member.' };

  const admin = createAdminClient();
  // Who has the date now (for the notices).
  const before = await fetchScheduleRows(admin, ctx.clubId, addDays(meetingDate, 1));
  const previous = before.find((r) => r.meeting_date === meetingDate)?.member_id ?? null;

  const { data: otherDate, error } = await admin.rpc('speaker_rotation_swap', {
    p_club: ctx.clubId,
    p_date: meetingDate,
    p_member: memberId,
    p_by: ctx.viewerId,
  });
  if (error) {
    console.error('[swapSpeakerDate] failed:', error);
    return { success: false, message: 'Could not change the presenter. Try again.' };
  }
  revalidatePath('/speakers');
  if (!otherDate) {
    return { success: false, message: 'That date could not be changed. Refresh the page and try again.' };
  }

  const told = await afterOrderChange(ctx.clubId);
  const other = otherDate as string;
  const changes = [{ memberId, oldDate: other === meetingDate ? null : other, newDate: meetingDate }];
  if (previous && previous !== memberId && other !== meetingDate) {
    changes.push({ memberId: previous, oldDate: meetingDate, newDate: other });
  }
  try {
    await notifySpeakerDateTrade({ clubId: ctx.clubId, changes, skip: told });
  } catch (err) {
    console.error('[swapSpeakerDate] notify failed:', err);
  }
  return { success: true };
}

// Puts a changed date (and the date it was traded with) back on the rotation.
export async function resetSpeakerDate(meetingDate: string): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };
  if (!DATE_RE.test(meetingDate)) return { success: false, message: 'Pick a meeting date.' };

  const admin = createAdminClient();
  const until = addDays(todayCentral(), 400);
  const before = await fetchScheduleRows(admin, ctx.clubId, until);

  const { error } = await admin.rpc('speaker_rotation_unpin', {
    p_club: ctx.clubId,
    p_date: meetingDate,
  });
  if (error) {
    console.error('[resetSpeakerDate] failed:', error);
    return { success: false, message: 'Could not reset that date. Try again.' };
  }
  revalidatePath('/speakers');
  const told = await afterOrderChange(ctx.clubId);

  // Tell anyone whose date moved back.
  const after = await fetchScheduleRows(admin, ctx.clubId, until);
  const was = new Map(before.map((r) => [r.meeting_date, r.member_id]));
  const changes = after
    .filter((r) => was.has(r.meeting_date) && was.get(r.meeting_date) !== r.member_id)
    .map((r) => ({
      memberId: r.member_id,
      oldDate: before.find((b) => b.member_id === r.member_id)?.meeting_date ?? null,
      newDate: r.meeting_date,
    }))
    .slice(0, 4);
  try {
    await notifySpeakerDateTrade({ clubId: ctx.clubId, changes, skip: told });
  } catch (err) {
    console.error('[resetSpeakerDate] notify failed:', err);
  }
  return { success: true };
}

// Saves the whole rotation order at once (drag and drop or keyboard on
// /speakers). `memberIds` is the full rotation, first = next meeting.
export async function reorderSpeakers(memberIds: string[]): Promise<SpeakerActionResult> {
  const ctx = await requireManager();
  if (!ctx.ok) return { success: false, message: ctx.message };
  if (
    !Array.isArray(memberIds) ||
    memberIds.length === 0 ||
    memberIds.length > 500 ||
    !memberIds.every((id) => typeof id === 'string' && UUID_RE.test(id)) ||
    new Set(memberIds).size !== memberIds.length
  ) {
    return { success: false, message: 'Invalid order.' };
  }

  const { data, error } = await createAdminClient().rpc('speaker_rotation_reorder', {
    p_club: ctx.clubId,
    p_order: memberIds,
  });
  if (error) {
    console.error('[reorderSpeakers] failed:', error);
    return { success: false, message: 'Could not save the new order. Try again.' };
  }
  revalidatePath('/speakers');
  if (!data) {
    return {
      success: false,
      message: 'The rotation changed while you were editing. The latest order is shown, so try again.',
    };
  }
  await afterOrderChange(ctx.clubId);
  return { success: true };
}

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
  if (!data) return { success: false, message: 'That member cannot move that way.' };
  await afterOrderChange(ctx.clubId);
  return { success: true };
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
  await afterOrderChange(ctx.clubId);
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
