'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createAdminClient } from '@/utils/supabase/admin';
import { getActionMember, isUuid } from '@/utils/supabase/lms';
import { parseVideoUrl } from '@/lib/lms/video';
import { parseDurationInput } from '@/lib/lms/format';
import { FIELD_LIMITS, firstLengthError } from '@/utils/validation';
import type { ActionResult, QuestionKind, UnitType } from '@/lib/lms/types';

// Course-builder writes. Admin-only: every action re-checks `is_admin` on the
// caller's own members row before touching anything, then writes through the
// service-role client (same shape as app/actions/seats.ts).

const NOT_ADMIN = 'Only admins can edit courses.';
const QUIZ_LIMITS = { questions: 50, options: 8 };

async function requireAdmin() {
  const member = await getActionMember();
  return member?.is_admin ? member : null;
}

function text(value: FormDataEntryValue | string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function revalidate(courseId: string) {
  revalidatePath('/dashboard/courses');
  revalidatePath(`/dashboard/courses/${courseId}`, 'layout');
  revalidatePath('/learn', 'layout');
}

// ------------------------------------------------------------------
// Courses
// ------------------------------------------------------------------

export async function createCourse(formData: FormData): Promise<void> {
  const member = await requireAdmin();
  if (!member) redirect('/access-denied');

  const title = text(formData.get('title'));
  if (!title || title.length > FIELD_LIMITS.shortText) {
    redirect(`/dashboard/courses?message=${encodeURIComponent('Could not create the course: give it a title of 200 characters or fewer.')}`);
  }

  const admin = createAdminClient();
  const { data: last } = await admin
    .from('lms_courses')
    .select('position')
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await admin
    .from('lms_courses')
    .insert({ title, created_by: member.id, position: (last?.position ?? -1) + 1 })
    .select('id')
    .maybeSingle();

  if (error || !data) {
    console.error('[lms] createCourse failed:', error?.message);
    redirect(`/dashboard/courses?message=${encodeURIComponent('Could not create the course. Please try again.')}`);
  }

  revalidatePath('/dashboard/courses');
  redirect(`/dashboard/courses/${data.id}`);
}

export async function updateCourse(
  courseId: string,
  input: {
    title: string;
    summary: string;
    description: string;
    instructorName: string;
    instructorTitle: string;
    coverImageUrl: string;
    isSequential: boolean;
  },
): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  if (!isUuid(courseId)) return { success: false, message: 'Course not found.' };

  const title = text(input.title);
  if (!title) return { success: false, message: 'Give the course a title.' };
  const lengthError = firstLengthError([
    ['Title', title, 'shortText'],
    ['Summary', input.summary, 'url'],
    ['Description', input.description, 'longText'],
    ['Instructor name', input.instructorName, 'name'],
    ['Instructor title', input.instructorTitle, 'shortText'],
    ['Cover image', input.coverImageUrl, 'url'],
  ]);
  if (lengthError) return { success: false, message: lengthError };

  // Only ever point at our own storage: this URL is rendered as an <img src>.
  const cover = text(input.coverImageUrl);
  const storageBase = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/course-images/`;
  if (cover && !cover.startsWith(storageBase)) {
    return { success: false, message: 'Upload the cover image using the button.' };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from('lms_courses')
    .update({
      title,
      summary: text(input.summary) || null,
      description: text(input.description) || null,
      instructor_name: text(input.instructorName) || null,
      instructor_title: text(input.instructorTitle) || null,
      cover_image_url: cover || null,
      is_sequential: !!input.isSequential,
      updated_at: new Date().toISOString(),
    })
    .eq('id', courseId);
  if (error) {
    console.error('[lms] updateCourse failed:', error.message);
    return { success: false, message: 'Could not save the course.' };
  }

  revalidate(courseId);
  return { success: true, message: 'Course saved.' };
}

// Publishing checks the course is actually takeable, so members never land on
// an empty course, a video with no video, or a quiz nobody can pass.
export async function setCourseStatus(courseId: string, publish: boolean): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  if (!isUuid(courseId)) return { success: false, message: 'Course not found.' };

  const admin = createAdminClient();

  if (publish) {
    const { data: units } = await admin
      .from('lms_units')
      .select('id, type, title, video_url, body_md')
      .eq('course_id', courseId);
    if (!units || units.length === 0) {
      return { success: false, message: 'Add at least one unit before publishing.' };
    }

    const problems: string[] = [];
    for (const u of units) {
      if (u.type === 'video' && !parseVideoUrl(u.video_url)) {
        problems.push(`“${u.title}” needs a YouTube or Vimeo link.`);
      }
      if (u.type === 'reading' && !text(u.body_md)) {
        problems.push(`“${u.title}” has no reading text.`);
      }
    }

    const quizzes = units.filter((u) => u.type === 'quiz');
    if (quizzes.length > 0) {
      const { data: questions } = await admin
        .from('lms_quiz_questions')
        .select('id, unit_id')
        .in('unit_id', quizzes.map((q) => q.id as string));
      const questionIds = (questions || []).map((q) => q.id as string);
      const { data: options } = questionIds.length
        ? await admin.from('lms_quiz_options').select('question_id, is_correct').in('question_id', questionIds)
        : { data: [] as { question_id: string; is_correct: boolean }[] };

      for (const quiz of quizzes) {
        const own = (questions || []).filter((q) => q.unit_id === quiz.id);
        if (own.length === 0) {
          problems.push(`“${quiz.title}” has no questions.`);
          continue;
        }
        const unanswerable = own.some(
          (q) => !(options || []).some((o) => o.question_id === q.id && o.is_correct),
        );
        if (unanswerable) problems.push(`“${quiz.title}” has a question with no correct answer.`);
      }
    }

    if (problems.length > 0) {
      return { success: false, message: `Fix these before publishing: ${problems.slice(0, 4).join(' ')}` };
    }
  }

  const now = new Date().toISOString();
  const { error } = await admin
    .from('lms_courses')
    .update(
      publish
        ? { status: 'published', published_at: now, updated_at: now }
        : { status: 'draft', updated_at: now },
    )
    .eq('id', courseId);
  if (error) return { success: false, message: 'Could not update the course.' };

  revalidate(courseId);
  return {
    success: true,
    message: publish ? 'Course published. Members can see it now.' : 'Course unpublished. Members can no longer see it.',
  };
}

// Deleting a course removes its modules, units, quizzes and every member's
// progress and notes on it (ON DELETE CASCADE).
export async function deleteCourse(courseId: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  if (!isUuid(courseId)) return { success: false, message: 'Course not found.' };

  const admin = createAdminClient();
  const { error } = await admin.from('lms_courses').delete().eq('id', courseId);
  if (error) return { success: false, message: 'Could not delete the course.' };

  revalidate(courseId);
  return { success: true };
}

// ------------------------------------------------------------------
// Ordering
// ------------------------------------------------------------------

type OrderedTable = 'lms_courses' | 'lms_modules' | 'lms_units';

// Moves a row one place up or down among its siblings, then rewrites every
// sibling's position 0..n so gaps or ties left by deletes heal themselves.
async function move(
  table: OrderedTable,
  id: string,
  direction: 'up' | 'down',
  scope: { column: string; value: string } | null,
): Promise<boolean> {
  const admin = createAdminClient();
  let query = admin.from(table).select('id, position').order('position').order('created_at');
  if (scope) query = query.eq(scope.column, scope.value);
  const { data } = await query;
  const ids = (data || []).map((r) => r.id as string);

  const from = ids.indexOf(id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= ids.length) return false;
  [ids[from], ids[to]] = [ids[to], ids[from]];

  const results = await Promise.all(
    ids.map((rowId, position) => admin.from(table).update({ position }).eq('id', rowId)),
  );
  return results.every((r) => !r.error);
}

async function nextPosition(table: OrderedTable, column: string, value: string): Promise<number> {
  const admin = createAdminClient();
  const { data } = await admin
    .from(table)
    .select('position')
    .eq(column, value)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.position ?? -1) + 1;
}

export async function moveCourse(courseId: string, direction: 'up' | 'down'): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  if (!isUuid(courseId)) return { success: false, message: 'Course not found.' };
  await move('lms_courses', courseId, direction, null);
  revalidate(courseId);
  return { success: true };
}

// ------------------------------------------------------------------
// Modules
// ------------------------------------------------------------------

export async function createModule(courseId: string, title: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  if (!isUuid(courseId)) return { success: false, message: 'Course not found.' };
  const name = text(title);
  if (!name || name.length > FIELD_LIMITS.shortText) {
    return { success: false, message: 'Give the module a title of 200 characters or fewer.' };
  }

  const admin = createAdminClient();
  const { error } = await admin.from('lms_modules').insert({
    course_id: courseId,
    title: name,
    position: await nextPosition('lms_modules', 'course_id', courseId),
  });
  if (error) return { success: false, message: 'Could not add the module.' };

  revalidate(courseId);
  return { success: true };
}

async function moduleCourse(moduleId: string): Promise<string | null> {
  if (!isUuid(moduleId)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from('lms_modules').select('course_id').eq('id', moduleId).maybeSingle();
  return (data?.course_id as string) || null;
}

export async function renameModule(moduleId: string, title: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const courseId = await moduleCourse(moduleId);
  if (!courseId) return { success: false, message: 'Module not found.' };
  const name = text(title);
  if (!name || name.length > FIELD_LIMITS.shortText) {
    return { success: false, message: 'Give the module a title of 200 characters or fewer.' };
  }

  const admin = createAdminClient();
  const { error } = await admin.from('lms_modules').update({ title: name }).eq('id', moduleId);
  if (error) return { success: false, message: 'Could not rename the module.' };

  revalidate(courseId);
  return { success: true };
}

export async function deleteModule(moduleId: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const courseId = await moduleCourse(moduleId);
  if (!courseId) return { success: false, message: 'Module not found.' };

  const admin = createAdminClient();
  const { error } = await admin.from('lms_modules').delete().eq('id', moduleId);
  if (error) return { success: false, message: 'Could not delete the module.' };

  revalidate(courseId);
  return { success: true };
}

export async function moveModule(moduleId: string, direction: 'up' | 'down'): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const courseId = await moduleCourse(moduleId);
  if (!courseId) return { success: false, message: 'Module not found.' };
  await move('lms_modules', moduleId, direction, { column: 'course_id', value: courseId });
  revalidate(courseId);
  return { success: true };
}

// ------------------------------------------------------------------
// Units
// ------------------------------------------------------------------

const UNIT_TYPES: UnitType[] = ['video', 'reading', 'quiz'];

export interface CreateUnitResult extends ActionResult {
  unitId?: string;
}

export async function createUnit(moduleId: string, type: UnitType, title: string): Promise<CreateUnitResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const courseId = await moduleCourse(moduleId);
  if (!courseId) return { success: false, message: 'Module not found.' };
  if (!UNIT_TYPES.includes(type)) return { success: false, message: 'Pick a unit type.' };
  const name = text(title);
  if (!name || name.length > FIELD_LIMITS.shortText) {
    return { success: false, message: 'Give the unit a title of 200 characters or fewer.' };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('lms_units')
    .insert({
      module_id: moduleId,
      course_id: courseId,
      type,
      title: name,
      position: await nextPosition('lms_units', 'module_id', moduleId),
    })
    .select('id')
    .maybeSingle();
  if (error || !data) return { success: false, message: 'Could not add the unit.' };

  revalidate(courseId);
  return { success: true, unitId: data.id as string };
}

async function unitRow(unitId: string) {
  if (!isUuid(unitId)) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from('lms_units')
    .select('id, course_id, module_id, type')
    .eq('id', unitId)
    .maybeSingle();
  return data as { id: string; course_id: string; module_id: string; type: UnitType } | null;
}

export async function deleteUnit(unitId: string): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const unit = await unitRow(unitId);
  if (!unit) return { success: false, message: 'Unit not found.' };

  const admin = createAdminClient();
  const { error } = await admin.from('lms_units').delete().eq('id', unitId);
  if (error) return { success: false, message: 'Could not delete the unit.' };

  revalidate(unit.course_id);
  return { success: true };
}

export async function moveUnit(unitId: string, direction: 'up' | 'down'): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const unit = await unitRow(unitId);
  if (!unit) return { success: false, message: 'Unit not found.' };
  await move('lms_units', unitId, direction, { column: 'module_id', value: unit.module_id });
  revalidate(unit.course_id);
  return { success: true };
}

export interface QuizDraftOption {
  label: string;
  isCorrect: boolean;
}

export interface QuizDraftQuestion {
  prompt: string;
  kind: QuestionKind;
  explanation: string;
  options: QuizDraftOption[];
}

export interface UnitInput {
  title: string;
  // "3:26", or a bare number of minutes.
  duration: string;
  videoUrl?: string;
  bodyMd?: string;
  passMark?: number;
  questions?: QuizDraftQuestion[];
}

// Saves a unit. For a quiz the questions are replaced wholesale: the editor
// sends the full list each time, so there is no per-question diffing to get
// wrong. Past attempts keep their scores (they are stored on the attempt).
export async function saveUnit(unitId: string, input: UnitInput): Promise<ActionResult> {
  if (!(await requireAdmin())) return { success: false, message: NOT_ADMIN };
  const unit = await unitRow(unitId);
  if (!unit) return { success: false, message: 'Unit not found.' };

  const title = text(input.title);
  if (!title || title.length > FIELD_LIMITS.shortText) {
    return { success: false, message: 'Give the unit a title of 200 characters or fewer.' };
  }

  const durationText = text(input.duration);
  const duration = parseDurationInput(durationText);
  if (durationText && duration === null) {
    return { success: false, message: 'Enter the length as minutes:seconds, for example 3:26.' };
  }

  const update: Record<string, unknown> = {
    title,
    duration_seconds: duration,
    updated_at: new Date().toISOString(),
  };

  if (unit.type === 'video') {
    const url = text(input.videoUrl);
    if (url.length > FIELD_LIMITS.url) return { success: false, message: 'That link is too long.' };
    if (url && !parseVideoUrl(url)) {
      return { success: false, message: 'That doesn’t look like a YouTube or Vimeo video link.' };
    }
    update.video_url = url || null;
  }

  if (unit.type === 'reading') {
    const body = typeof input.bodyMd === 'string' ? input.bodyMd : '';
    if (body.length > 100_000) return { success: false, message: 'That reading is too long.' };
    update.body_md = body.trim() ? body : null;
  }

  let questions: QuizDraftQuestion[] = [];
  if (unit.type === 'quiz') {
    const passMark = Math.round(Number(input.passMark));
    if (!Number.isFinite(passMark) || passMark < 1 || passMark > 100) {
      return { success: false, message: 'The pass mark must be between 1 and 100.' };
    }
    update.pass_mark = passMark;

    questions = Array.isArray(input.questions) ? input.questions : [];
    if (questions.length > QUIZ_LIMITS.questions) {
      return { success: false, message: `A quiz can have up to ${QUIZ_LIMITS.questions} questions.` };
    }
    for (const [i, q] of questions.entries()) {
      const n = i + 1;
      const options = Array.isArray(q.options) ? q.options.filter((o) => text(o.label)) : [];
      if (!text(q.prompt)) return { success: false, message: `Question ${n} needs its question text.` };
      if (text(q.prompt).length > FIELD_LIMITS.longText || text(q.explanation).length > FIELD_LIMITS.longText) {
        return { success: false, message: `Question ${n} is too long.` };
      }
      if (options.length < 2) return { success: false, message: `Question ${n} needs at least two options.` };
      if (options.length > QUIZ_LIMITS.options) {
        return { success: false, message: `Question ${n} can have up to ${QUIZ_LIMITS.options} options.` };
      }
      if (options.some((o) => text(o.label).length > FIELD_LIMITS.url)) {
        return { success: false, message: `An option in question ${n} is too long.` };
      }
      const correct = options.filter((o) => o.isCorrect).length;
      if (correct === 0) return { success: false, message: `Mark the correct answer for question ${n}.` };
      if (q.kind !== 'multiple' && correct > 1) {
        return {
          success: false,
          message: `Question ${n} has more than one correct answer. Switch it to “select all that apply”, or mark just one.`,
        };
      }
    }
  }

  const admin = createAdminClient();
  const { error } = await admin.from('lms_units').update(update).eq('id', unitId);
  if (error) {
    console.error('[lms] saveUnit failed:', error.message);
    return { success: false, message: 'Could not save the unit.' };
  }

  if (unit.type === 'quiz') {
    const { error: clearError } = await admin.from('lms_quiz_questions').delete().eq('unit_id', unitId);
    if (clearError) return { success: false, message: 'Could not save the questions.' };

    for (const [position, q] of questions.entries()) {
      const { data: inserted, error: questionError } = await admin
        .from('lms_quiz_questions')
        .insert({
          unit_id: unitId,
          prompt: text(q.prompt),
          kind: q.kind === 'multiple' ? 'multiple' : 'single',
          explanation: text(q.explanation) || null,
          position,
        })
        .select('id')
        .maybeSingle();
      if (questionError || !inserted) return { success: false, message: 'Could not save the questions.' };

      const { error: optionError } = await admin.from('lms_quiz_options').insert(
        q.options
          .filter((o) => text(o.label))
          .map((o, optionPosition) => ({
            question_id: inserted.id,
            label: text(o.label),
            is_correct: !!o.isCorrect,
            position: optionPosition,
          })),
      );
      if (optionError) return { success: false, message: 'Could not save the questions.' };
    }
  }

  revalidate(unit.course_id);
  return { success: true, message: 'Unit saved.' };
}
