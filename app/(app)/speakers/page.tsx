import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { getActiveClubId } from '@/utils/activeClub';
import { membershipGateRedirect } from '@/utils/membership';
import { MEETING_DAY_LABELS } from '@/utils/meetingWeek';
import { getClubSchedule, SCHEDULE_DAYS, todayCentral } from '@/lib/speakers/rotation';
import { SpeakerSchedule } from './SpeakerSchedule';

export const dynamic = 'force-dynamic';

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">{children}</main>;
}

// Featured presenter schedule: every member of the club can see who presents
// at each meeting over the next 60 days. Directors and admins can reorder the
// rotation, mark a date as "no meeting", and take members in or out.
export default async function SpeakersPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const member = await getMemberForUser(supabase, user);
  if (!member || !member.is_active) redirect('/access-denied');
  if (!member.profile_completed_at) redirect('/onboarding');
  const gate = membershipGateRedirect(member);
  if (gate) redirect(gate);

  const canManage = !!(member.is_admin || member.club_director);
  const clubId = await getActiveClubId(member);

  if (!clubId) {
    return (
      <Shell>
        <h1 className="mb-4 text-4xl font-black leading-tight tracking-tight text-foreground">
          Featured Presenters
        </h1>
        <p className="text-muted-foreground">
          {member.is_admin
            ? 'Pick a club from the switcher in the top bar to view its presenter schedule.'
            : 'You are not assigned to a club yet, so there is no presenter schedule to show.'}
        </p>
      </Shell>
    );
  }

  const schedule = await getClubSchedule(clubId, SCHEDULE_DAYS);
  if (!schedule) redirect('/access-denied');

  const meetingDayLabel =
    schedule.meetingDay != null ? MEETING_DAY_LABELS[schedule.meetingDay] : null;

  return (
    <Shell>
      <div className="mb-8">
        <h1 className="text-4xl font-black leading-tight tracking-tight text-foreground">
          Featured Presenters
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {schedule.clubName}
          {meetingDayLabel ? ` · meets ${meetingDayLabel}s` : ''}. Each week one member is the
          featured presenter. The rotation repeats, so here is everyone scheduled over the next{' '}
          {SCHEDULE_DAYS} days.
        </p>
      </div>

      <SpeakerSchedule
        entries={schedule.entries}
        order={schedule.order}
        excluded={schedule.excluded}
        viewerId={member.id as string}
        canManage={canManage}
        today={todayCentral()}
        meetingDaySet={schedule.meetingDay != null}
      />
    </Shell>
  );
}
