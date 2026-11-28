import Link from 'next/link';
import { GraduationCap, Plus } from 'lucide-react';
import { getOutlines, listCourses, requireCourseAdmin } from '@/utils/supabase/lms';
import { orderedUnits } from '@/lib/lms/progress';
import FlashMessage from '@/components/FlashMessage';
import SubmitButton from '@/components/SubmitButton';
import { createCourse } from '@/app/actions/lmsAdmin';
import { CourseRowActions } from '@/components/learn/admin/CourseRowActions';
import { inputClass, primaryButton } from '@/components/learn/admin/fields';

export const dynamic = 'force-dynamic';

// Admin course list: create a course, open the builder, set the catalog order.
export default async function CoursesAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ message?: string }>;
}) {
  await requireCourseAdmin();
  const { message } = await searchParams;

  const outlines = await getOutlines(await listCourses({ includeDrafts: true }));

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="text-4xl font-black leading-tight tracking-tight text-foreground">Courses</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Build the courses members see in Learn. A course stays hidden from members until you publish it.
        </p>
      </div>

      <FlashMessage message={message} />

      <form action={createCourse} className="mb-10 flex flex-wrap gap-3 rounded-xl border border-gray-100 bg-white p-5 shadow-card">
        <label htmlFor="new-course" className="sr-only">New course title</label>
        <input id="new-course" name="title" required maxLength={200} placeholder="New course title" className={`${inputClass} min-w-[12rem] flex-1`} />
        <SubmitButton pendingLabel="Creating…" className={`${primaryButton} w-full sm:w-auto`}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New course
        </SubmitButton>
      </form>

      {outlines.length === 0 ? (
        <div className="rounded-xl border border-gray-100 bg-white p-8 text-center shadow-card sm:p-12">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <GraduationCap className="h-7 w-7" aria-hidden="true" />
          </span>
          <h2 className="mt-5 text-2xl font-bold leading-snug text-foreground">No courses yet</h2>
          <p className="mx-auto mt-2 max-w-md text-base leading-relaxed text-gray-500">
            Name your first course above. You can then add modules, videos, readings and quizzes.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card">
          {outlines.map((course, index) => {
            const units = orderedUnits(course);
            const isPublished = course.status === 'published';
            return (
              <li key={course.id} className="flex items-center gap-3 px-4 py-5 sm:px-5">
                <Link href={`/dashboard/courses/${course.id}`} className="min-w-0 flex-1 hover:text-secondary">
                  <span className="block break-words text-lg font-semibold leading-snug text-foreground">
                    {course.title}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ${
                        isPublished ? 'bg-primary/10 text-primary' : 'bg-accent/20 text-yellow-800'
                      }`}
                    >
                      {isPublished ? 'Published' : 'Draft'}
                    </span>
                    <span>
                      {course.modules.length} {course.modules.length === 1 ? 'module' : 'modules'} · {units.length}{' '}
                      {units.length === 1 ? 'unit' : 'units'} · {course.is_sequential ? 'Taken in order' : 'Any order'}
                    </span>
                  </span>
                </Link>
                <CourseRowActions
                  courseId={course.id}
                  title={course.title}
                  isFirst={index === 0}
                  isLast={index === outlines.length - 1}
                />
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
