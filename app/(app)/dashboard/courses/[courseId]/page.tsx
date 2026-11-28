import { notFound } from 'next/navigation';
import { getCourseOutline, requireCourseAdmin } from '@/utils/supabase/lms';
import { CourseBuilder } from '@/components/learn/admin/CourseBuilder';

export const dynamic = 'force-dynamic';

export default async function CourseBuilderPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  await requireCourseAdmin();

  const course = await getCourseOutline(courseId, { includeDrafts: true });
  if (!course) notFound();

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <CourseBuilder key={course.id} course={course} />
    </main>
  );
}
