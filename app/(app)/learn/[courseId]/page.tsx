import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, CheckCircle2, ListOrdered, Play, Shuffle } from 'lucide-react';
import { completedSet, getCourseOutline, getProgress, requireLearner } from '@/utils/supabase/lms';
import { courseProgress, firstIncompleteUnit, isUnitUnlocked, orderedUnits } from '@/lib/lms/progress';
import { formatDuration } from '@/lib/lms/format';
import { CourseCover } from '@/components/learn/CourseCover';
import { CourseTabs } from '@/components/learn/CourseTabs';
import { ContentsList } from '@/components/learn/ContentsList';
import { ProgressBar } from '@/components/learn/ProgressBar';

export const dynamic = 'force-dynamic';

export default async function CoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const member = await requireLearner();
  const isAdmin = !!member.is_admin;

  const course = await getCourseOutline(courseId, { includeDrafts: isAdmin });
  if (!course) notFound();

  const completed = completedSet(await getProgress(member.id, [course.id]));
  const units = orderedUnits(course);
  const progress = courseProgress(units.map((u) => u.id), completed);
  const resumeUnit = firstIncompleteUnit(course, completed) ?? units[0] ?? null;
  const lockedIds = units.filter((u) => !isUnitUnlocked(course, completed, u.id, isAdmin)).map((u) => u.id);
  const length = formatDuration(units.reduce((sum, u) => sum + (u.duration_seconds || 0), 0));

  const overview = (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {course.modules.length} {course.modules.length === 1 ? 'module' : 'modules'} · {units.length}{' '}
        {units.length === 1 ? 'unit' : 'units'}
        {length ? ` · ${length}` : ''}
      </p>
      {course.description ? (
        <p className="whitespace-pre-line text-base leading-relaxed text-gray-900">{course.description}</p>
      ) : (
        course.summary && <p className="text-base leading-relaxed text-gray-900">{course.summary}</p>
      )}
      <p className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm text-gray-700">
        {course.is_sequential ? (
          <>
            <ListOrdered className="mt-0.5 h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
            This course is taken in order. Each unit unlocks when you finish the one before it.
          </>
        ) : (
          <>
            <Shuffle className="mt-0.5 h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
            Take this course in any order. Jump to whichever unit you need from the Contents tab.
          </>
        )}
      </p>
      {course.instructor_name && (
        <div className="border-t border-gray-200 pt-5">
          <p className="text-sm text-muted-foreground">Instructor</p>
          <p className="text-lg font-semibold text-foreground">{course.instructor_name}</p>
          {course.instructor_title && <p className="text-gray-700">{course.instructor_title}</p>}
        </div>
      )}
    </div>
  );

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-4 sm:px-6 lg:px-8">
      <Link
        href="/learn"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-secondary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All courses
      </Link>

      {course.status !== 'published' && (
        <p className="mb-4 mt-2 rounded-lg border-l-4 border-accent bg-accent/10 px-4 py-3 text-sm text-foreground">
          This course is a draft. Only admins can see it until it is published.
        </p>
      )}

      <div className="mt-2 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card">
        <CourseCover src={course.cover_image_url} />
        <div className="p-5 sm:p-6">
          <h1 className="text-3xl font-black leading-tight tracking-tight text-foreground sm:text-4xl">
            {course.title}
          </h1>
          {course.summary && <p className="mt-2 text-base leading-relaxed text-gray-500">{course.summary}</p>}

          {units.length > 0 && (
            <>
              <div className="mt-6 flex items-center gap-3">
                <ProgressBar percent={progress.percent} label={`${course.title} progress`} />
                <span className="shrink-0 text-sm font-medium text-gray-500">
                  {progress.done} of {progress.total} complete
                </span>
              </div>
              {resumeUnit && (
                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                  <Link
                    href={`/learn/${course.id}/${resumeUnit.id}`}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors duration-200 hover:bg-secondary focus-visible:outline-primary sm:w-auto"
                  >
                    <Play className="h-5 w-5" aria-hidden="true" />
                    {progress.complete ? 'Review course' : progress.started ? 'Resume learning' : 'Start course'}
                  </Link>
                  {progress.complete ? (
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Course completed
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">Up next: {resumeUnit.title}</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="mt-8">
        <CourseTabs
          initial={progress.started ? 'contents' : 'overview'}
          overview={overview}
          contents={
            <ContentsList
              courseId={course.id}
              modules={course.modules}
              completedIds={[...completed]}
              lockedIds={lockedIds}
            />
          }
        />
      </div>
    </main>
  );
}
