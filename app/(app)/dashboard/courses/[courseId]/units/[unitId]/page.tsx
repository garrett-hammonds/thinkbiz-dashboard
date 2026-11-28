import { notFound } from 'next/navigation';
import { getCourseOutline, getQuizWithAnswers, getUnit, requireCourseAdmin } from '@/utils/supabase/lms';
import { UnitEditor } from '@/components/learn/admin/UnitEditor';

export const dynamic = 'force-dynamic';

export default async function UnitEditorPage({
  params,
}: {
  params: Promise<{ courseId: string; unitId: string }>;
}) {
  const { courseId, unitId } = await params;
  await requireCourseAdmin();

  const [course, unit] = await Promise.all([
    getCourseOutline(courseId, { includeDrafts: true }),
    getUnit(unitId),
  ]);
  if (!course || !unit || unit.course_id !== course.id) notFound();

  const questions = unit.type === 'quiz' ? await getQuizWithAnswers(unit.id) : [];

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      <UnitEditor courseId={course.id} courseTitle={course.title} unit={unit} initialQuestions={questions} />
    </main>
  );
}
