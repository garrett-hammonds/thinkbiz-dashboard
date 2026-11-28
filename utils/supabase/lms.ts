import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { membershipGateRedirect } from '@/utils/membership';
import type {
  Course,
  CourseOutline,
  ModuleOutline,
  Note,
  QuizQuestionWithAnswers,
  Unit,
  UnitProgress,
  UnitSummary,
} from '@/lib/lms/types';

// Data access for the Learn area.
//
// Reads run on the service-role client, like the member directory: the pages
// and actions that call these have already established who the viewer is
// (requireLearner / requireCourseAdmin below), and each helper takes the
// viewer's rights as an argument (`includeDrafts`, a member id) rather than
// trusting RLS to work it out. RLS on the lms_* tables is still in place as a
// second line of defence for anything that reaches Supabase from a browser.

const COURSE_FIELDS =
  'id, title, summary, description, cover_image_url, instructor_name, instructor_title, status, is_sequential, position, published_at';
const MODULE_FIELDS = 'id, course_id, title, position';
const UNIT_SUMMARY_FIELDS = 'id, module_id, course_id, type, title, position, duration_seconds';
const UNIT_FIELDS = `${UNIT_SUMMARY_FIELDS}, video_url, body_md, pass_mark`;

// The members row, as far as Learn reads it.
export interface LmsMember {
  id: string;
  is_admin?: boolean | null;
  club_director?: boolean | null;
  current_club_id?: string | null;
}

// ------------------------------------------------------------------
// Who is asking
// ------------------------------------------------------------------

// The standard signed-in-member gate every page in the app runs (see
// app/(app)/directory/page.tsx). Learn adds nothing on top of it: there is no
// per-course price, tier or entitlement, so any member who can use the app can
// take every published course.
export async function requireLearner(): Promise<LmsMember> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const member = await getMemberForUser(supabase, user);
  if (!member || !member.is_active) redirect('/access-denied');
  if (!member.profile_completed_at) redirect('/onboarding');

  const gate = membershipGateRedirect(member);
  if (gate) redirect(gate);

  return member as LmsMember;
}

// Course authoring is admin-only.
export async function requireCourseAdmin(): Promise<LmsMember> {
  const member = await requireLearner();
  if (!member.is_admin) redirect('/access-denied');
  return member;
}

// Progress reports: admins and club directors.
export async function requireReportViewer(): Promise<LmsMember> {
  const member = await requireLearner();
  if (!member.is_admin && !member.club_director) redirect('/access-denied');
  return member;
}

// For server actions, which return a message instead of redirecting.
export async function getActionMember(): Promise<LmsMember | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const member = await getMemberForUser(supabase, user);
  if (!member || !member.is_active) return null;
  if (membershipGateRedirect(member)) return null;
  return member as LmsMember;
}

// ------------------------------------------------------------------
// Courses
// ------------------------------------------------------------------

export async function listCourses(opts: { includeDrafts?: boolean } = {}): Promise<Course[]> {
  const admin = createAdminClient();
  let query = admin
    .from('lms_courses')
    .select(COURSE_FIELDS)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });
  if (!opts.includeDrafts) query = query.eq('status', 'published');
  const { data, error } = await query;
  if (error) {
    console.error('[lms] listCourses failed:', error.message);
    return [];
  }
  return (data || []) as Course[];
}

// Outlines (modules + unit summaries) for a set of courses, in display order.
export async function getOutlines(courses: Course[]): Promise<CourseOutline[]> {
  if (courses.length === 0) return [];
  const admin = createAdminClient();
  const ids = courses.map((c) => c.id);

  const [{ data: modules }, { data: units }] = await Promise.all([
    admin.from('lms_modules').select(MODULE_FIELDS).in('course_id', ids).order('position'),
    admin.from('lms_units').select(UNIT_SUMMARY_FIELDS).in('course_id', ids).order('position'),
  ]);

  const quizIds = (units || []).filter((u) => u.type === 'quiz').map((u) => u.id as string);
  const questionCounts = new Map<string, number>();
  if (quizIds.length > 0) {
    const { data: questions } = await admin
      .from('lms_quiz_questions')
      .select('unit_id')
      .in('unit_id', quizIds);
    for (const q of questions || []) {
      questionCounts.set(q.unit_id as string, (questionCounts.get(q.unit_id as string) || 0) + 1);
    }
  }

  const unitsByModule = new Map<string, UnitSummary[]>();
  for (const u of units || []) {
    const list = unitsByModule.get(u.module_id as string) || [];
    list.push({
      id: u.id,
      module_id: u.module_id,
      type: u.type,
      title: u.title,
      position: u.position,
      duration_seconds: u.duration_seconds,
      question_count: questionCounts.get(u.id as string) || 0,
    });
    unitsByModule.set(u.module_id as string, list);
  }

  const modulesByCourse = new Map<string, ModuleOutline[]>();
  for (const m of modules || []) {
    const list = modulesByCourse.get(m.course_id as string) || [];
    list.push({ ...(m as ModuleOutline), units: unitsByModule.get(m.id as string) || [] });
    modulesByCourse.set(m.course_id as string, list);
  }

  return courses.map((c) => ({ ...c, modules: modulesByCourse.get(c.id) || [] }));
}

// One course with its contents. Drafts are only returned when the caller says
// the viewer may see them (admins).
export async function getCourseOutline(
  courseId: string,
  opts: { includeDrafts?: boolean } = {},
): Promise<CourseOutline | null> {
  if (!isUuid(courseId)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from('lms_courses').select(COURSE_FIELDS).eq('id', courseId).maybeSingle();
  if (!data) return null;
  const course = data as Course;
  if (course.status !== 'published' && !opts.includeDrafts) return null;
  const [outline] = await getOutlines([course]);
  return outline;
}

export async function getUnit(unitId: string): Promise<Unit | null> {
  if (!isUuid(unitId)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from('lms_units').select(UNIT_FIELDS).eq('id', unitId).maybeSingle();
  return (data as Unit) || null;
}

// A quiz's questions WITH the answers. Server-only by construction (this file
// imports 'server-only'); callers strip `is_correct` and `explanation` before
// anything is sent to a member who has not submitted yet.
export async function getQuizWithAnswers(unitId: string): Promise<QuizQuestionWithAnswers[]> {
  const admin = createAdminClient();
  const { data: questions } = await admin
    .from('lms_quiz_questions')
    .select('id, prompt, kind, explanation, position')
    .eq('unit_id', unitId)
    .order('position');
  if (!questions || questions.length === 0) return [];

  const { data: options } = await admin
    .from('lms_quiz_options')
    .select('id, question_id, label, is_correct, position')
    .in('question_id', questions.map((q) => q.id as string))
    .order('position');

  return questions.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    kind: q.kind,
    explanation: q.explanation,
    options: (options || [])
      .filter((o) => o.question_id === q.id)
      .map((o) => ({ id: o.id, label: o.label, is_correct: !!o.is_correct })),
  }));
}

// ------------------------------------------------------------------
// A member's own state
// ------------------------------------------------------------------

export async function getProgress(memberId: string, courseIds?: string[]): Promise<UnitProgress[]> {
  if (courseIds && courseIds.length === 0) return [];
  const admin = createAdminClient();
  let query = admin
    .from('lms_unit_progress')
    .select('unit_id, completed_at, last_position_seconds, updated_at')
    .eq('member_id', memberId)
    .order('updated_at', { ascending: false });
  if (courseIds) query = query.in('course_id', courseIds);
  const { data } = await query;
  return (data || []) as UnitProgress[];
}

export function completedSet(progress: UnitProgress[]): Set<string> {
  return new Set(progress.filter((p) => p.completed_at).map((p) => p.unit_id));
}

export interface AttemptSummary {
  attempts: number;
  bestScore: number | null;
  passed: boolean;
}

export async function getAttemptSummary(memberId: string, unitId: string): Promise<AttemptSummary> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('lms_quiz_attempts')
    .select('score_pct, passed')
    .eq('member_id', memberId)
    .eq('unit_id', unitId);
  const rows = data || [];
  return {
    attempts: rows.length,
    bestScore: rows.length ? Math.max(...rows.map((r) => r.score_pct as number)) : null,
    passed: rows.some((r) => r.passed),
  };
}

export async function getNotes(memberId: string, unitId: string): Promise<Note[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('lms_notes')
    .select('id, body, video_seconds, created_at, updated_at')
    .eq('member_id', memberId)
    .eq('unit_id', unitId)
    .order('created_at', { ascending: true });
  return (data || []) as Note[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Route params arrive as free text; a non-uuid would make Postgres throw
// instead of returning "not found".
export function isUuid(value: string | null | undefined): value is string {
  return !!value && UUID.test(value);
}
