import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { CourseCover } from './CourseCover';
import { ProgressBar } from './ProgressBar';
import { formatDuration } from '@/lib/lms/format';
import type { CourseProgress } from '@/lib/lms/progress';

export interface CourseCardData {
  id: string;
  title: string;
  summary: string | null;
  coverImageUrl: string | null;
  unitCount: number;
  totalSeconds: number;
  isDraft: boolean;
  progress: CourseProgress;
}

export function CourseCard({ course }: { course: CourseCardData }) {
  const { progress } = course;
  const length = formatDuration(course.totalSeconds);
  return (
    <Link
      href={`/learn/${course.id}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card transition-all duration-200 hover:-translate-y-[2px] hover:shadow-card-hover focus-visible:outline-primary"
    >
      <CourseCover src={course.coverImageUrl} />
      <div className="flex flex-1 flex-col p-5">
        {(course.isDraft || progress.complete) && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
          {course.isDraft && (
            <span className="inline-flex items-center rounded-full bg-accent/20 px-3 py-0.5 text-sm font-medium text-yellow-800">
              Draft
            </span>
          )}
          {progress.complete && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-0.5 text-sm font-medium text-primary">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Completed
            </span>
          )}
          </div>
        )}
        <h3 className="text-xl font-semibold leading-snug text-foreground group-hover:text-secondary">
          {course.title}
        </h3>
        {course.summary && (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-gray-500">{course.summary}</p>
        )}
        <p className="mt-3 text-sm text-muted-foreground">
          {course.unitCount} {course.unitCount === 1 ? 'unit' : 'units'}
          {length ? ` · ${length}` : ''}
        </p>
        <div className="mt-auto pt-5">
          {progress.started && !progress.complete ? (
            <div className="flex items-center gap-3">
              <ProgressBar percent={progress.percent} label={`${course.title} progress`} />
              <span className="shrink-0 text-sm font-medium text-gray-500">{progress.percent}%</span>
            </div>
          ) : (
            <span className="text-sm font-semibold text-primary">
              {progress.complete ? 'Review course' : 'Start course'}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
