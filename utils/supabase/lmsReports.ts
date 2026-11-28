import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { getOutlines, listCourses } from '@/utils/supabase/lms';
import { orderedUnits } from '@/lib/lms/progress';
import type { CourseOutline } from '@/lib/lms/types';

// Learning progress for one club, for the director / admin reports.
//
// Reads on the service-role client; the pages that call this have already
// checked the viewer is an admin or a club director and resolved which club
// they may see (utils/activeClub.ts), so a director only ever gets their own
// club's members.

const PAGE = 1000;

// Supabase returns at most 1000 rows per request; a busy club's progress can
// exceed that, so page through until a short page comes back.
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = await page(from, from + PAGE - 1);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
}

export interface ReportMember {
  id: string;
  name: string;
}

export interface MemberCourseRow {
  member: ReportMember;
  done: number;
  total: number;
  percent: number;
  complete: boolean;
  started: boolean;
  // Mean of the member's best score on each quiz they have attempted.
  quizAverage: number | null;
  lastActivity: string | null;
}

export interface CourseReport {
  course: CourseOutline;
  unitCount: number;
  memberCount: number;
  started: number;
  completed: number;
  // Across members who have started.
  averagePercent: number | null;
  averageQuizScore: number | null;
  rows: MemberCourseRow[];
}

export interface ClubReport {
  clubName: string;
  courses: CourseReport[];
}

const mean = (values: number[]) =>
  values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;

export async function getClubLearningReport(clubId: string, onlyCourseId?: string): Promise<ClubReport> {
  const admin = createAdminClient();

  const [{ data: club }, { data: memberRows }, allCourses] = await Promise.all([
    admin.from('clubs').select('name, display_name').eq('id', clubId).maybeSingle(),
    admin
      .from('members')
      .select('id, first_name, last_name, email')
      .eq('current_club_id', clubId)
      .eq('is_active', true)
      .order('first_name', { ascending: true }),
    listCourses(),
  ]);

  const courses = onlyCourseId ? allCourses.filter((c) => c.id === onlyCourseId) : allCourses;
  const outlines = await getOutlines(courses);

  const members: ReportMember[] = (memberRows || []).map((m) => ({
    id: m.id as string,
    name: `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim() || (m.email as string) || 'Member',
  }));
  const memberIds = members.map((m) => m.id);
  const courseIds = outlines.map((c) => c.id);

  type ProgressRow = { member_id: string; unit_id: string; completed_at: string | null; updated_at: string };
  type AttemptRow = { member_id: string; unit_id: string; course_id: string; score_pct: number; created_at: string };

  const [progress, attempts] =
    memberIds.length && courseIds.length
      ? await Promise.all([
          fetchAll<ProgressRow>((from, to) =>
            admin
              .from('lms_unit_progress')
              .select('member_id, unit_id, completed_at, updated_at')
              .in('member_id', memberIds)
              .in('course_id', courseIds)
              .order('id')
              .range(from, to),
          ),
          fetchAll<AttemptRow>((from, to) =>
            admin
              .from('lms_quiz_attempts')
              .select('member_id, unit_id, course_id, score_pct, created_at')
              .in('member_id', memberIds)
              .in('course_id', courseIds)
              .order('id')
              .range(from, to),
          ),
        ])
      : [[], []];

  const reports: CourseReport[] = outlines.map((course) => {
    const unitIds = new Set(orderedUnits(course).map((u) => u.id));
    const total = unitIds.size;

    const rows: MemberCourseRow[] = members.map((member) => {
      const mine = progress.filter((p) => p.member_id === member.id && unitIds.has(p.unit_id));
      const done = mine.filter((p) => p.completed_at).length;

      // Best score per quiz, then the average of those.
      const best = new Map<string, number>();
      const myAttempts = attempts.filter((a) => a.member_id === member.id && unitIds.has(a.unit_id));
      for (const a of myAttempts) best.set(a.unit_id, Math.max(best.get(a.unit_id) ?? 0, a.score_pct));

      const stamps = [...mine.map((p) => p.updated_at), ...myAttempts.map((a) => a.created_at)].sort();

      return {
        member,
        done,
        total,
        percent: total === 0 ? 0 : Math.round((done / total) * 100),
        complete: total > 0 && done === total,
        started: mine.length > 0 || myAttempts.length > 0,
        quizAverage: mean([...best.values()]),
        lastActivity: stamps.length ? stamps[stamps.length - 1] : null,
      };
    });

    const startedRows = rows.filter((r) => r.started);
    return {
      course,
      unitCount: total,
      memberCount: members.length,
      started: startedRows.length,
      completed: rows.filter((r) => r.complete).length,
      averagePercent: mean(startedRows.map((r) => r.percent)),
      averageQuizScore: mean(rows.flatMap((r) => (r.quizAverage === null ? [] : [r.quizAverage]))),
      rows,
    };
  });

  return {
    clubName: (club?.display_name as string) || (club?.name as string) || 'your club',
    courses: reports,
  };
}
