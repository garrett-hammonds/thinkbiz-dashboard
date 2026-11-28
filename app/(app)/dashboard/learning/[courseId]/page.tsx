import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireReportViewer } from '@/utils/supabase/lms';
import { getClubLearningReport } from '@/utils/supabase/lmsReports';
import { getActiveClubId } from '@/utils/activeClub';
import { ProgressBar } from '@/components/learn/ProgressBar';

export const dynamic = 'force-dynamic';

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// One course, member by member, for the viewer's club.
export default async function CourseProgressPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const member = await requireReportViewer();
  const clubId = await getActiveClubId(member);
  if (!clubId) notFound();

  const report = await getClubLearningReport(clubId, courseId);
  const course = report.courses[0];
  if (!course) notFound();

  // Furthest along first; members who have not started last, by name.
  const rows = [...course.rows].sort(
    (a, b) => b.percent - a.percent || Number(b.started) - Number(a.started) || a.member.name.localeCompare(b.member.name),
  );

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/learning"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-secondary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Learning Progress
      </Link>
      <div className="mb-8 mt-2">
        <h1 className="text-3xl font-black leading-tight tracking-tight text-foreground sm:text-4xl">
          {course.course.title}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {report.clubName} · {course.started} of {course.memberCount} started · {course.completed} completed
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-gray-100 bg-white p-8 text-center text-gray-500 shadow-card">
          This club has no active members yet.
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card">
          {rows.map((row) => (
            <li key={row.member.id} className="px-4 py-5 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="font-semibold text-foreground">{row.member.name}</span>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-medium ${
                    row.complete
                      ? 'bg-primary/10 text-primary'
                      : row.started
                        ? 'bg-secondary/10 text-secondary'
                        : 'bg-muted text-gray-600'
                  }`}
                >
                  {row.complete ? 'Completed' : row.started ? 'In progress' : 'Not started'}
                </span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <ProgressBar percent={row.percent} label={`${row.member.name} progress`} />
                <span className="w-12 shrink-0 text-right text-sm font-medium text-gray-500">{row.percent}%</span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {row.done} of {row.total} units
                {row.quizAverage !== null && ` · Quiz average ${row.quizAverage}%`}
                {row.lastActivity && ` · Last active ${dateFormat.format(new Date(row.lastActivity))}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
