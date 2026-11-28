import { GraduationCap } from 'lucide-react';
import {
  completedSet,
  getOutlines,
  getProgress,
  listCourses,
  requireLearner,
} from '@/utils/supabase/lms';
import { courseProgress, firstIncompleteUnit, orderedUnits } from '@/lib/lms/progress';
import { CourseCard, type CourseCardData } from '@/components/learn/CourseCard';
import { ContinueCard } from '@/components/learn/ContinueCard';

export const dynamic = 'force-dynamic';

// The course catalog. Every published course is listed for every member —
// there are no paid or locked courses. Admins also see drafts, so they can
// preview a course before publishing it.
export default async function LearnPage() {
  const member = await requireLearner();

  const courses = await listCourses({ includeDrafts: !!member.is_admin });
  const [outlines, progress] = await Promise.all([
    getOutlines(courses),
    getProgress(member.id, courses.map((c) => c.id)),
  ]);
  const completed = completedSet(progress);

  const cards: CourseCardData[] = outlines.map((course) => {
    const units = orderedUnits(course);
    return {
      id: course.id,
      title: course.title,
      summary: course.summary,
      coverImageUrl: course.cover_image_url,
      unitCount: units.length,
      totalSeconds: units.reduce((sum, u) => sum + (u.duration_seconds || 0), 0),
      isDraft: course.status !== 'published',
      progress: courseProgress(units.map((u) => u.id), completed),
    };
  });

  // "Continue learning": the unfinished course the member touched most
  // recently. `progress` is newest-first.
  const unitCourse = new Map<string, string>();
  for (const course of outlines) for (const u of orderedUnits(course)) unitCourse.set(u.id, course.id);
  let resume: { course: (typeof outlines)[number]; percent: number } | null = null;
  for (const row of progress) {
    const course = outlines.find((c) => c.id === unitCourse.get(row.unit_id));
    const card = cards.find((c) => c.id === course?.id);
    if (course && card && !card.progress.complete) {
      resume = { course, percent: card.progress.percent };
      break;
    }
  }
  const resumeUnit = resume ? firstIncompleteUnit(resume.course, completed) : null;

  return (
    <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-4xl font-black leading-tight tracking-tight text-foreground">Learn</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Courses for ThinkBiz members. Everything here is included with your membership.
        </p>
      </div>

      {resume && resumeUnit && (
        <div className="mb-10">
          <ContinueCard
            courseId={resume.course.id}
            courseTitle={resume.course.title}
            coverImageUrl={resume.course.cover_image_url}
            percent={resume.percent}
            nextUnit={resumeUnit}
          />
        </div>
      )}

      {cards.length === 0 ? (
        <div className="rounded-xl border border-gray-100 bg-white p-8 text-center shadow-card sm:p-12">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <GraduationCap className="h-7 w-7" aria-hidden="true" />
          </span>
          <h2 className="mt-5 text-2xl font-bold leading-snug text-foreground">Courses are on the way</h2>
          <p className="mx-auto mt-2 max-w-md text-base leading-relaxed text-gray-500">
            There are no courses yet. New ones will appear here as soon as they are published.
          </p>
        </div>
      ) : (
        <section aria-labelledby="all-courses">
          <h2 id="all-courses" className="mb-4 text-2xl font-bold leading-snug text-foreground">
            All courses
          </h2>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
