import Link from 'next/link';
import { Play } from 'lucide-react';
import { CourseCover } from './CourseCover';
import { ProgressBar } from './ProgressBar';
import { unitMeta } from '@/lib/lms/format';
import type { UnitSummary } from '@/lib/lms/types';

// "Pick up where you left off": the course the member touched most recently
// and has not finished, with the next unit one tap away.
export function ContinueCard({
  courseId,
  courseTitle,
  coverImageUrl,
  percent,
  nextUnit,
}: {
  courseId: string;
  courseTitle: string;
  coverImageUrl: string | null;
  percent: number;
  nextUnit: UnitSummary;
}) {
  return (
    <section
      aria-labelledby="continue-heading"
      className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card sm:flex"
    >
      <div className="sm:w-72 sm:shrink-0">
        <CourseCover src={coverImageUrl} className="sm:h-full" />
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <p id="continue-heading" className="text-sm font-semibold uppercase tracking-wide text-primary">
          Continue learning
        </p>
        <Link
          href={`/learn/${courseId}`}
          className="flex min-h-11 items-center text-2xl font-bold leading-snug text-foreground hover:text-secondary"
        >
          {courseTitle}
        </Link>
        <div className="mt-4 flex items-center gap-3">
          <ProgressBar percent={percent} label={`${courseTitle} progress`} />
          <span className="shrink-0 text-sm font-medium text-gray-500">{percent}% complete</span>
        </div>
        <p className="mt-5 text-sm text-muted-foreground">Up next</p>
        <p className="font-semibold text-foreground">{nextUnit.title}</p>
        <p className="text-sm text-muted-foreground">{unitMeta(nextUnit)}</p>
        <Link
          href={`/learn/${courseId}/${nextUnit.id}`}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors duration-200 hover:bg-secondary focus-visible:outline-primary sm:self-start"
        >
          <Play className="h-5 w-5" aria-hidden="true" />
          Resume learning
        </Link>
      </div>
    </section>
  );
}
