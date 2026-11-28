import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { requireReportViewer } from '@/utils/supabase/lms';
import { getClubLearningReport } from '@/utils/supabase/lmsReports';
import { getActiveClubId } from '@/utils/activeClub';
import { ProgressBar } from '@/components/learn/ProgressBar';

export const dynamic = 'force-dynamic';

// How a club's members are getting on with each course. Directors see their
// own club; admins see the club picked in the club switcher.
export default async function LearningProgressPage() {
  const member = await requireReportViewer();
  const clubId = await getActiveClubId(member);

  if (!clubId) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="mb-4 text-4xl font-black leading-tight tracking-tight text-foreground">Learning Progress</h1>
        <p className="text-muted-foreground">
          {member.is_admin
            ? 'Pick a club from the switcher in the top bar to see its learning progress.'
            : "You aren't assigned to a club yet, so there is no progress to show."}
        </p>
      </main>
    );
  }

  const report = await getClubLearningReport(clubId);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-4xl font-black leading-tight tracking-tight text-foreground">Learning Progress</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          How {report.clubName}&apos;s members are getting on with each course.
        </p>
      </div>

      {report.courses.length === 0 ? (
        <p className="rounded-xl border border-gray-100 bg-white p-8 text-center text-gray-500 shadow-card">
          No courses have been published yet.
        </p>
      ) : (
        <ul className="space-y-6">
          {report.courses.map((r) => {
            const completedPct = r.memberCount ? Math.round((r.completed / r.memberCount) * 100) : 0;
            return (
              <li key={r.course.id}>
                <Link
                  href={`/dashboard/learning/${r.course.id}`}
                  className="block rounded-xl border border-gray-100 bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-[2px] hover:shadow-card-hover focus-visible:outline-primary"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="min-w-0 truncate text-xl font-semibold leading-snug text-foreground">
                      {r.course.title}
                    </h2>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" aria-hidden="true" />
                  </div>
                  <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                    <Stat label="Started" value={`${r.started} of ${r.memberCount}`} />
                    <Stat label="Completed" value={`${r.completed} of ${r.memberCount}`} />
                    <Stat label="Average progress" value={r.averagePercent === null ? '—' : `${r.averagePercent}%`} />
                    <Stat label="Average quiz score" value={r.averageQuizScore === null ? '—' : `${r.averageQuizScore}%`} />
                  </dl>
                  <div className="mt-5 flex items-center gap-3">
                    <ProgressBar percent={completedPct} label={`Members who completed ${r.course.title}`} />
                    <span className="shrink-0 text-sm font-medium text-gray-500">{completedPct}% completed</span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold text-foreground">{value}</dd>
    </div>
  );
}
