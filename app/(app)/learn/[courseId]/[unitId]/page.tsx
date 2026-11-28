import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import {
  completedSet,
  getAttemptSummary,
  getCourseOutline,
  getNotes,
  getProgress,
  getQuizWithAnswers,
  getUnit,
  requireLearner,
} from '@/utils/supabase/lms';
import { firstIncompleteUnit, isUnitUnlocked, neighbours, orderedUnits } from '@/lib/lms/progress';
import { unitMeta } from '@/lib/lms/format';
import { parseVideoUrl } from '@/lib/lms/video';
import { ContentsList } from '@/components/learn/ContentsList';
import { ReadingBody } from '@/components/learn/ReadingBody';
import { UnitExperience } from '@/components/learn/UnitExperience';
import type { QuizQuestion } from '@/lib/lms/types';

export const dynamic = 'force-dynamic';

export default async function UnitPage({
  params,
}: {
  params: Promise<{ courseId: string; unitId: string }>;
}) {
  const { courseId, unitId } = await params;
  const member = await requireLearner();
  const isAdmin = !!member.is_admin;

  const [course, unit] = await Promise.all([
    getCourseOutline(courseId, { includeDrafts: isAdmin }),
    getUnit(unitId),
  ]);
  if (!course || !unit || unit.course_id !== course.id) notFound();

  const progress = await getProgress(member.id, [course.id]);
  const completed = completedSet(progress);

  // A course that must be taken in order: a locked unit's URL sends the member
  // to the unit they are actually up to, rather than showing it.
  if (!isUnitUnlocked(course, completed, unit.id, isAdmin)) {
    const upTo = firstIncompleteUnit(course, completed);
    redirect(upTo ? `/learn/${course.id}/${upTo.id}` : `/learn/${course.id}`);
  }

  const units = orderedUnits(course);
  const summary = units.find((u) => u.id === unit.id);
  const { previous, next, index, total } = neighbours(course, unit.id);
  const lockedIds = units.filter((u) => !isUnitUnlocked(course, completed, u.id, isAdmin)).map((u) => u.id);
  const moduleTitle = course.modules.find((m) => m.id === unit.module_id)?.title;

  const [notes, quiz, attempts] = await Promise.all([
    getNotes(member.id, unit.id),
    unit.type === 'quiz' ? getQuizWithAnswers(unit.id) : Promise.resolve([]),
    unit.type === 'quiz' ? getAttemptSummary(member.id, unit.id) : Promise.resolve(null),
  ]);

  // Strip the answers and explanations: members only get them back with a
  // marked attempt (app/actions/lms.ts submitQuizAttempt).
  const questions: QuizQuestion[] = quiz.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    kind: q.kind,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
  }));

  const row = progress.find((p) => p.unit_id === unit.id);
  const isComplete = completed.has(unit.id);

  return (
    <main className="mx-auto w-full max-w-4xl pb-40 sm:px-6 sm:pt-4 lg:px-8 lg:pb-16">
      <div className="px-4 py-1 sm:px-0 sm:pb-2 sm:pt-0">
        <Link
          href={`/learn/${course.id}`}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-secondary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {course.title}
        </Link>
      </div>

      <UnitExperience
        // A fresh instance per unit, so one unit's state never leaks into the next.
        key={unit.id}
        courseId={course.id}
        unit={{ id: unit.id, type: unit.type, title: unit.title, passMark: unit.pass_mark }}
        meta={[
          moduleTitle,
          summary ? unitMeta(summary) : null,
          `${index + 1} of ${total}`,
        ]
          .filter(Boolean)
          .join(' · ')}
        video={unit.type === 'video' ? parseVideoUrl(unit.video_url) : null}
        // Start a finished video from the top; resume an unfinished one.
        startSeconds={isComplete ? 0 : row?.last_position_seconds || 0}
        questions={questions}
        bestScore={attempts?.bestScore ?? null}
        alreadyPassed={attempts?.passed ?? false}
        initiallyComplete={isComplete}
        mustFinishFirst={course.is_sequential && !isAdmin}
        previousId={previous?.id ?? null}
        nextId={next?.id ?? null}
        notes={notes}
        contents={
          <ContentsList
            courseId={course.id}
            modules={course.modules}
            completedIds={[...completed]}
            lockedIds={lockedIds}
            currentUnitId={unit.id}
          />
        }
      >
        {unit.type === 'reading' &&
          (unit.body_md?.trim() ? (
            <ReadingBody markdown={unit.body_md} />
          ) : (
            <p className="text-muted-foreground">This reading has no content yet.</p>
          ))}
      </UnitExperience>
    </main>
  );
}
