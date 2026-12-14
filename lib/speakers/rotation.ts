import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/utils/supabase/admin';
import { isPaywallExempt } from '@/utils/membership';

// Featured presenter rotation. The order, skips and all the date math live in
// Postgres (see supabase/migrations/*_speaker_rotation_*.sql): each club has a
// repeating list where position 0 presents at the next meeting. This module
// only reads the schedule the database computes and decorates it with names.

// How far ahead the schedule shows (Dirk asked for 60 days of planning time).
export const SCHEDULE_DAYS = 60;

export const TIME_ZONE = 'America/Chicago';

export interface ScheduleMember {
  id: string;
  name: string;
  firstName: string | null;
  headshot: string | null;
  company: string | null;
}

export interface ScheduleEntry {
  date: string; // YYYY-MM-DD
  // null for a skipped date (no meeting)
  member: ScheduleMember | null;
  skipped: boolean;
  skipNote: string | null;
  // A director picked this date's presenter (it does not follow the rotation).
  changed: boolean;
}

export interface ClubSchedule {
  clubId: string;
  clubName: string;
  meetingDay: number | null;
  entries: ScheduleEntry[];
  // The rotation in order, starting with the next presenter.
  order: ScheduleMember[];
  // Active members who are not in the rotation (taken out, or not added yet).
  excluded: ScheduleMember[];
}

// Today's calendar date in Oklahoma, as YYYY-MM-DD.
export function todayCentral(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

// "Tuesday, December 9"
export function formatMeetingDate(isoDate: string, opts: { year?: boolean } = {}): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(opts.year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

// The day the presenter's weekly reminder goes out: the Monday of the meeting
// week, or the Friday before when the club meets on a Monday.
export function reminderDateFor(meetingDate: string): string {
  const dow = weekdayOf(meetingDate);
  if (dow === 1) return addDays(meetingDate, -3);
  const sinceMonday = (dow + 6) % 7;
  return addDays(meetingDate, -sinceMonday);
}

function toMember(m: {
  id: string;
  first_name: string | null;
  last_name: string | null;
  member_headshot: string | null;
  company_name: string | null;
}): ScheduleMember {
  return {
    id: m.id,
    name: `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim() || 'Member',
    firstName: m.first_name,
    headshot: m.member_headshot,
    company: m.company_name,
  };
}

const MEMBER_FIELDS = 'id, first_name, last_name, member_headshot, company_name';

// Raw schedule rows from the database through `until` (inclusive).
export async function fetchScheduleRows(
  admin: SupabaseClient,
  clubId: string,
  until: string,
): Promise<{ meeting_date: string; member_id: string; slot: number }[]> {
  const { data, error } = await admin.rpc('speaker_rotation_schedule', {
    p_club: clubId,
    p_until: until,
  });
  if (error) {
    console.error('[speakers] schedule rpc failed:', error);
    return [];
  }
  return (data ?? []) as { meeting_date: string; member_id: string; slot: number }[];
}

export async function getClubSchedule(
  clubId: string,
  days: number = SCHEDULE_DAYS,
): Promise<ClubSchedule | null> {
  const admin = createAdminClient();
  const today = todayCentral();
  const until = addDays(today, days);

  const { data: club } = await admin
    .from('clubs')
    .select('id, name, display_name, meeting_day')
    .eq('id', clubId)
    .maybeSingle();
  if (!club) return null;

  // The schedule call also rolls the rotation forward, so read the order after.
  const rows = await fetchScheduleRows(admin, clubId, until);

  const [{ data: rotation }, { data: skips }, { data: exclusions }, { data: pins }] = await Promise.all([
    admin.from('speaker_rotation').select('member_id, position').eq('club_id', clubId).order('position'),
    admin
      .from('speaker_rotation_skips')
      .select('meeting_date, note')
      .eq('club_id', clubId)
      .gte('meeting_date', today)
      .lte('meeting_date', until),
    admin.from('speaker_rotation_exclusions').select('member_id').eq('club_id', clubId),
    admin
      .from('speaker_rotation_assignments')
      .select('meeting_date')
      .eq('club_id', clubId)
      .gte('meeting_date', today)
      .lte('meeting_date', until),
  ]);
  const pinned = new Set((pins ?? []).map((p) => p.meeting_date as string));

  const ids = new Set<string>();
  for (const r of rotation ?? []) ids.add(r.member_id as string);
  for (const e of exclusions ?? []) ids.add(e.member_id as string);

  const members = new Map<string, ScheduleMember>();
  if (ids.size > 0) {
    const { data: memberRows } = await admin
      .from('members')
      .select(MEMBER_FIELDS)
      .in('id', Array.from(ids));
    for (const m of memberRows ?? []) members.set(m.id as string, toMember(m as never));
  }

  const entries: ScheduleEntry[] = rows.map((r) => ({
    date: r.meeting_date,
    member: members.get(r.member_id) ?? null,
    skipped: false,
    skipNote: null,
    changed: pinned.has(r.meeting_date),
  }));
  for (const s of skips ?? []) {
    entries.push({
      date: s.meeting_date as string,
      member: null,
      skipped: true,
      skipNote: (s.note as string | null) ?? null,
      changed: false,
    });
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));

  // Active members of this club who are not in the rotation: ones a director
  // took out, plus new members the database did not add on its own (it adds a
  // member automatically once their dues are paid, or right away for directors,
  // admins and billing-exempt members). Canceled members cannot present.
  const inRotation = new Set((rotation ?? []).map((r) => r.member_id as string));
  const { data: roster } = await admin
    .from('members')
    .select(`${MEMBER_FIELDS}, subscription_status, is_admin, club_director, billing_exempt`)
    .eq('current_club_id', clubId)
    .eq('is_active', true);
  const excluded: ScheduleMember[] = (roster ?? [])
    .filter((m) => !inRotation.has(m.id as string))
    .filter((m) => m.subscription_status !== 'canceled' || isPaywallExempt(m as never))
    .map((m) => toMember(m as never))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    clubId,
    clubName: (club.display_name as string) || (club.name as string) || 'Your club',
    meetingDay: (club.meeting_day as number | null) ?? null,
    entries,
    order: (rotation ?? [])
      .map((r) => members.get(r.member_id as string))
      .filter((m): m is ScheduleMember => !!m),
    excluded,
  };
}

// This week's presenter for a club (for the dashboard card), or null.
export async function getNextPresenter(
  clubId: string,
): Promise<{ date: string; member: ScheduleMember } | null> {
  const admin = createAdminClient();
  const today = todayCentral();
  const rows = await fetchScheduleRows(admin, clubId, addDays(today, 7));
  const first = rows[0];
  if (!first) return null;
  const { data: m } = await admin.from('members').select(MEMBER_FIELDS).eq('id', first.member_id).maybeSingle();
  if (!m) return null;
  return { date: first.meeting_date, member: toMember(m as never) };
}
