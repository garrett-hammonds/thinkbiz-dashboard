'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  completedSet,
  getActionMember,
  getCourseOutline,
  getProgress,
  getQuizWithAnswers,
  getUnit,
  isUuid,
  type LmsMember,
} from '@/utils/supabase/lms';
import { gradeQuiz, isUnitUnlocked } from '@/lib/lms/progress';
import { FIELD_LIMITS } from '@/utils/validation';
import type { ActionResult, CourseOutline, Note, QuizAnswers, QuizResult, Unit } from '@/lib/lms/types';

// Member-side writes for the Learn area: video position, completing a unit,
// submitting a quiz, and private notes.
//
// Progress and quiz attempts have no member-writable RLS (see the lms
// migration), so everything here runs on the service-role client and the
// checks in `unitContext` are the gate:
//   - the caller is an active member,
//   - the unit belongs to a course they can see (published, or they're an admin),
//   - and, when the course must be taken in order, the unit is unlocked.

interface UnitContext {
  member: LmsMember;
  unit: Unit;
  course: CourseOutline;
  completed: Set<string>;
}

async function unitContext(unitId: string): Promise<UnitContext | string> {
  if (!isUuid(unitId)) return 'That unit could not be found.';

  const member = await getActionMember();
  if (!member) return 'You must be signed in.';

  const unit = await getUnit(unitId);
  if (!unit) return 'That unit could not be found.';

  const course = await getCourseOutline(unit.course_id, { includeDrafts: !!member.is_admin });
  if (!course) return 'That course is not available.';

  const completed = completedSet(await getProgress(member.id, [course.id]));
  if (!isUnitUnlocked(course, completed, unit.id, !!member.is_admin)) {
    return 'Complete the previous unit first.';
  }

  return { member, unit, course, completed };
}

function revalidateCourse(courseId: string, unitId?: string) {
  revalidatePath('/learn');
  revalidatePath(`/learn/${courseId}`);
  if (unitId) revalidatePath(`/learn/${courseId}/${unitId}`);
}

async function upsertProgress(
  ctx: UnitContext,
  fields: { completed?: boolean; positionSeconds?: number },
): Promise<string | null> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const row: Record<string, unknown> = {
    member_id: ctx.member.id,
    unit_id: ctx.unit.id,
    course_id: ctx.unit.course_id,
    updated_at: now,
  };
  if (fields.positionSeconds !== undefined) row.last_position_seconds = fields.positionSeconds;
  // Never clear or move an existing completion date: finishing a unit twice
  // keeps the first date, and saving a video position must not un-complete it.
  if (fields.completed && !ctx.completed.has(ctx.unit.id)) row.completed_at = now;

  const { error } = await admin
    .from('lms_unit_progress')
    .upsert(row, { onConflict: 'member_id,unit_id' });
  if (error) {
    console.error('[lms] progress upsert failed:', error.message);
    return 'Could not save your progress. Please try again.';
  }
  return null;
}

// Called every few seconds while a video plays, so it stays quiet: no
// revalidation, and failures are not surfaced to the member.
export async function saveVideoPosition(unitId: string, seconds: number): Promise<ActionResult> {
  const ctx = await unitContext(unitId);
  if (typeof ctx === 'string') return { success: false, message: ctx };
  if (ctx.unit.type !== 'video') return { success: false };

  const position = Math.max(0, Math.min(Math.floor(Number(seconds) || 0), 24 * 60 * 60));
  const error = await upsertProgress(ctx, { positionSeconds: position });
  return error ? { success: false, message: error } : { success: true };
}

// Videos and readings. Quizzes are completed by passing them, never from here.
export async function markUnitComplete(unitId: string): Promise<ActionResult> {
  const ctx = await unitContext(unitId);
  if (typeof ctx === 'string') return { success: false, message: ctx };
  if (ctx.unit.type === 'quiz') {
    return { success: false, message: 'Pass the quiz to complete this unit.' };
  }

  const error = await upsertProgress(ctx, { completed: true });
  if (error) return { success: false, message: error };

  revalidateCourse(ctx.unit.course_id, ctx.unit.id);
  return { success: true };
}

export interface QuizSubmitResult extends ActionResult {
  result?: QuizResult;
}

// Grades on the server and returns the marked result, including which options
// were correct — the first time the answers leave the server.
export async function submitQuizAttempt(unitId: string, answers: QuizAnswers): Promise<QuizSubmitResult> {
  const ctx = await unitContext(unitId);
  if (typeof ctx === 'string') return { success: false, message: ctx };
  if (ctx.unit.type !== 'quiz') return { success: false, message: 'That unit is not a quiz.' };

  const questions = await getQuizWithAnswers(ctx.unit.id);
  if (questions.length === 0) {
    return { success: false, message: 'This quiz has no questions yet.' };
  }

  const safeAnswers: QuizAnswers =
    answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {};
  const result = gradeQuiz(questions, safeAnswers, ctx.unit.pass_mark);

  const admin = createAdminClient();
  const { error } = await admin.from('lms_quiz_attempts').insert({
    member_id: ctx.member.id,
    unit_id: ctx.unit.id,
    course_id: ctx.unit.course_id,
    score_pct: result.scorePct,
    passed: result.passed,
    // Store what was graded (known option ids only), not the raw payload.
    answers: Object.fromEntries(result.questions.map((q) => [q.questionId, q.selectedOptionIds])),
  });
  if (error) {
    console.error('[lms] attempt insert failed:', error.message);
    return { success: false, message: 'Could not save your attempt. Please try again.' };
  }

  if (result.passed) {
    const progressError = await upsertProgress(ctx, { completed: true });
    if (progressError) return { success: false, message: progressError };
  }

  revalidateCourse(ctx.unit.course_id, ctx.unit.id);
  return { success: true, result };
}

// ------------------------------------------------------------------
// Private notes
// ------------------------------------------------------------------

export interface NoteResult extends ActionResult {
  note?: Note;
}

const NOTE_FIELDS = 'id, body, video_seconds, created_at, updated_at';

export async function saveNote(input: {
  unitId: string;
  noteId?: string;
  body: string;
  videoSeconds?: number | null;
}): Promise<NoteResult> {
  const body = (input.body || '').trim();
  if (!body) return { success: false, message: 'Write something first.' };
  if (body.length > FIELD_LIMITS.longText) {
    return { success: false, message: `Notes must be ${FIELD_LIMITS.longText} characters or fewer.` };
  }

  const ctx = await unitContext(input.unitId);
  if (typeof ctx === 'string') return { success: false, message: ctx };

  const admin = createAdminClient();

  if (input.noteId) {
    if (!isUuid(input.noteId)) return { success: false, message: 'That note could not be found.' };
    const { data, error } = await admin
      .from('lms_notes')
      .update({ body, updated_at: new Date().toISOString() })
      .eq('id', input.noteId)
      .eq('member_id', ctx.member.id) // only ever your own note
      .select(NOTE_FIELDS)
      .maybeSingle();
    if (error || !data) return { success: false, message: 'Could not save your note.' };
    return { success: true, note: data as Note };
  }

  const seconds =
    ctx.unit.type === 'video' && typeof input.videoSeconds === 'number' && input.videoSeconds > 0
      ? Math.floor(input.videoSeconds)
      : null;

  const { data, error } = await admin
    .from('lms_notes')
    .insert({ member_id: ctx.member.id, unit_id: ctx.unit.id, body, video_seconds: seconds })
    .select(NOTE_FIELDS)
    .maybeSingle();
  if (error || !data) {
    console.error('[lms] note insert failed:', error?.message);
    return { success: false, message: 'Could not save your note.' };
  }
  return { success: true, note: data as Note };
}

export async function deleteNote(noteId: string): Promise<ActionResult> {
  if (!isUuid(noteId)) return { success: false, message: 'That note could not be found.' };
  const member = await getActionMember();
  if (!member) return { success: false, message: 'You must be signed in.' };

  const admin = createAdminClient();
  const { error } = await admin.from('lms_notes').delete().eq('id', noteId).eq('member_id', member.id);
  if (error) return { success: false, message: 'Could not delete your note.' };
  return { success: true };
}
