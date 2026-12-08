import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { dispatchNotifications } from '@/lib/notifications/dispatch';
import {
  speakerDirectorAlertEmail,
  speakerReminderEmail,
  speakerReplacementEmail,
} from '@/lib/email/templates';
import {
  addDays,
  fetchScheduleRows,
  formatMeetingDate,
  reminderDateFor,
  todayCentral,
} from '@/lib/speakers/rotation';

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL || 'https://app.thinkbiz.solutions';
}

function scheduleUrl(): string {
  return `${siteUrl()}/speakers`;
}

const REASON_LABELS: Record<string, string> = {
  removed: 'removed from the club',
  canceled: 'membership canceled',
  moved: 'moved to another club',
  deleted: 'account deleted',
  excluded: 'taken out of the rotation by a director',
};

function clubName(club: { name?: string | null; display_name?: string | null } | null): string {
  return club?.display_name || club?.name || 'your club';
}

// Sends the "someone left the rotation" notices for one change row: the
// member who now has the leaving member's slot hears right away, and the
// club's directors are asked to reach out to them. Claims the row first
// (notified_at), so the webhook and the cron backstop never both send.
export async function processSpeakerChange(changeId: string): Promise<boolean> {
  const admin = createAdminClient();

  const { data: claimed } = await admin
    .from('speaker_rotation_changes')
    .update({ notified_at: new Date().toISOString() })
    .eq('id', changeId)
    .is('notified_at', null)
    .select('id, club_id, removed_member_name, reason, slot_date, replacement_member_id')
    .maybeSingle();
  if (!claimed) return false;

  const today = todayCentral();
  const { data: club } = await admin
    .from('clubs')
    .select('name, display_name, archived_at')
    .eq('id', claimed.club_id)
    .maybeSingle();
  if (!club || club.archived_at) return true;

  const slotDate = claimed.slot_date as string | null;
  // A slot in the past can't be helped any more; nothing to send.
  if (!slotDate || slotDate < today) return true;

  const dateLabel = formatMeetingDate(slotDate);
  const name = clubName(club);
  const url = scheduleUrl();

  let replacement: { id: string; first_name: string | null; last_name: string | null; email: string | null; phone_number: string | null } | null = null;
  if (claimed.replacement_member_id) {
    const { data } = await admin
      .from('members')
      .select('id, first_name, last_name, email, phone_number')
      .eq('id', claimed.replacement_member_id)
      .maybeSingle();
    replacement = data ?? null;
  }

  const sends: Promise<void>[] = [];

  if (replacement) {
    sends.push(
      dispatchNotifications({
        category: 'speaker',
        recipientMemberIds: [replacement.id],
        push: {
          title: 'Presenter schedule change',
          body: `You are now the featured presenter on ${dateLabel}.`,
          url,
          tag: `speaker-change-${claimed.id}`,
        },
        email: speakerReplacementEmail({
          firstName: replacement.first_name ?? undefined,
          clubName: name,
          dateLabel,
          url,
        }),
      }),
    );
    // If this week's reminder window has already opened, this notice covers it.
    if (today >= reminderDateFor(slotDate)) {
      await admin
        .from('speaker_rotation_reminders')
        .upsert(
          { club_id: claimed.club_id, meeting_date: slotDate, member_id: replacement.id },
          { onConflict: 'club_id,meeting_date' },
        );
    }
  }

  // A director who took someone out of the rotation already knows.
  if (claimed.reason !== 'excluded') {
    const { data: directors } = await admin
      .from('members')
      .select('id')
      .eq('current_club_id', claimed.club_id)
      .eq('club_director', true)
      .eq('is_active', true);
    const directorIds = (directors ?? []).map((d) => d.id as string);
    if (directorIds.length > 0) {
      const replacementName = replacement
        ? `${replacement.first_name ?? ''} ${replacement.last_name ?? ''}`.trim()
        : null;
      const leavingName = (claimed.removed_member_name as string | null) || 'A member';
      sends.push(
        dispatchNotifications({
          category: 'speaker',
          recipientMemberIds: directorIds,
          push: {
            title: 'Presenter change',
            body: replacementName
              ? `${leavingName} left the rotation. ${replacementName} now presents on ${dateLabel}.`
              : `${leavingName} left the rotation, which is now empty.`,
            url,
            tag: `speaker-director-${claimed.id}`,
          },
          email: speakerDirectorAlertEmail({
            clubName: name,
            leavingName,
            reasonLabel: REASON_LABELS[claimed.reason as string] ?? 'left the club',
            dateLabel: replacementName ? dateLabel : null,
            replacementName,
            replacementEmail: replacement?.email ?? null,
            replacementPhone: replacement?.phone_number ?? null,
            url,
          }),
        }),
      );
    }
  }

  await Promise.allSettled(sends);
  return true;
}

// Cron backstop: any change the webhook missed (older than a few minutes).
export async function processPendingSpeakerChanges(): Promise<number> {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data } = await admin
    .from('speaker_rotation_changes')
    .select('id')
    .is('notified_at', null)
    .lte('created_at', cutoff)
    .order('created_at')
    .limit(100);
  let sent = 0;
  for (const row of data ?? []) {
    if (await processSpeakerChange(row.id as string)) sent += 1;
  }
  return sent;
}

// Daily: reminds each club's presenter during the week of their meeting
// (from the Monday of that week, or the Friday before a Monday meeting).
// One reminder per club per meeting date, recorded in speaker_rotation_reminders.
export async function sendDueSpeakerReminders(): Promise<{ clubs: number; reminded: number }> {
  const admin = createAdminClient();
  const today = todayCentral();

  const { data: clubs } = await admin
    .from('clubs')
    .select('id, name, display_name')
    .is('archived_at', null);

  let reminded = 0;
  for (const club of clubs ?? []) {
    const rows = await fetchScheduleRows(admin, club.id as string, addDays(today, 7));
    const next = rows[0];
    if (!next) continue;
    if (today < reminderDateFor(next.meeting_date) || today > next.meeting_date) continue;

    const { data: claimed } = await admin
      .from('speaker_rotation_reminders')
      .upsert(
        { club_id: club.id, meeting_date: next.meeting_date, member_id: next.member_id },
        { onConflict: 'club_id,meeting_date', ignoreDuplicates: true },
      )
      .select('club_id');
    if (!claimed || claimed.length === 0) continue;

    const { data: member } = await admin
      .from('members')
      .select('id, first_name')
      .eq('id', next.member_id)
      .maybeSingle();
    if (!member) continue;

    const dateLabel = formatMeetingDate(next.meeting_date);
    const url = scheduleUrl();
    await dispatchNotifications({
      category: 'speaker',
      recipientMemberIds: [member.id as string],
      push: {
        title: 'You are presenting this week',
        body: `You are the featured presenter on ${dateLabel}.`,
        url,
        tag: `speaker-reminder-${club.id}-${next.meeting_date}`,
      },
      email: speakerReminderEmail({
        firstName: (member.first_name as string | null) ?? undefined,
        clubName: clubName(club),
        dateLabel,
        url,
      }),
    });
    reminded += 1;
  }

  return { clubs: clubs?.length ?? 0, reminded };
}
