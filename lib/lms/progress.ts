import type {
  CourseOutline,
  QuestionResult,
  QuizAnswers,
  QuizQuestionWithAnswers,
  QuizResult,
  UnitSummary,
} from './types';

// Pure course-progress rules. No database access, so the same functions decide
// what the contents list shows, what the unit page allows, and what the server
// actions accept — the "in order" rule cannot drift between the three.

// Every unit in the order a member meets them: module by module.
export function orderedUnits(course: Pick<CourseOutline, 'modules'>): UnitSummary[] {
  return course.modules.flatMap((m) => m.units);
}

// A unit is open when:
//   - the course lets members jump around (the default), or
//   - the viewer is an admin previewing it, or
//   - it is already complete (finished work can always be revisited), or
//   - every unit before it is complete.
export function isUnitUnlocked(
  course: Pick<CourseOutline, 'modules' | 'is_sequential'>,
  completed: ReadonlySet<string>,
  unitId: string,
  isAdmin = false,
): boolean {
  if (!course.is_sequential || isAdmin) return true;
  if (completed.has(unitId)) return true;
  for (const unit of orderedUnits(course)) {
    if (unit.id === unitId) return true;
    if (!completed.has(unit.id)) return false;
  }
  return false; // not part of this course
}

// The first unit the member has not finished, or null when the course is done.
// This is where "Resume" and a redirect away from a locked unit both land.
export function firstIncompleteUnit(
  course: Pick<CourseOutline, 'modules'>,
  completed: ReadonlySet<string>,
): UnitSummary | null {
  return orderedUnits(course).find((u) => !completed.has(u.id)) ?? null;
}

export function neighbours(
  course: Pick<CourseOutline, 'modules'>,
  unitId: string,
): { previous: UnitSummary | null; next: UnitSummary | null; index: number; total: number } {
  const units = orderedUnits(course);
  const index = units.findIndex((u) => u.id === unitId);
  return {
    previous: index > 0 ? units[index - 1] : null,
    next: index >= 0 && index < units.length - 1 ? units[index + 1] : null,
    index,
    total: units.length,
  };
}

export interface CourseProgress {
  total: number;
  done: number;
  percent: number;
  complete: boolean;
  started: boolean;
}

export function courseProgress(unitIds: readonly string[], completed: ReadonlySet<string>): CourseProgress {
  const total = unitIds.length;
  const done = unitIds.filter((id) => completed.has(id)).length;
  return {
    total,
    done,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    complete: total > 0 && done === total,
    started: done > 0,
  };
}

// Marks a quiz. A question is right only when the chosen options are exactly
// the correct ones — on a "select all that apply" question, a missing or an
// extra tick both count as wrong. Unknown option ids are ignored, so a
// tampered submission cannot score.
export function gradeQuiz(
  questions: QuizQuestionWithAnswers[],
  answers: QuizAnswers,
  passMark: number,
): QuizResult {
  const results: QuestionResult[] = questions.map((q) => {
    const valid = new Set(q.options.map((o) => o.id));
    const correctOptionIds = q.options.filter((o) => o.is_correct).map((o) => o.id);
    const raw = Array.isArray(answers[q.id]) ? answers[q.id] : [];
    const selectedOptionIds = [...new Set(raw.filter((id) => valid.has(id)))];
    const correct =
      correctOptionIds.length > 0 &&
      selectedOptionIds.length === correctOptionIds.length &&
      correctOptionIds.every((id) => selectedOptionIds.includes(id));
    return {
      questionId: q.id,
      correct,
      selectedOptionIds,
      correctOptionIds,
      explanation: q.explanation,
    };
  });

  const total = results.length;
  const correctCount = results.filter((r) => r.correct).length;
  const scorePct = total === 0 ? 0 : Math.round((correctCount / total) * 100);
  return {
    scorePct,
    passed: total > 0 && scorePct >= passMark,
    passMark,
    correctCount,
    total,
    questions: results,
  };
}
