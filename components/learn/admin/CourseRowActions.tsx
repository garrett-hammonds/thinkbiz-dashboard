'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { moveCourse } from '@/app/actions/lmsAdmin';
import { iconButton } from './fields';

// Reorders a course in the catalog. The order here is the order members see.
export function CourseRowActions({
  courseId,
  title,
  isFirst,
  isLast,
}: {
  courseId: string;
  title: string;
  isFirst: boolean;
  isLast: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const move = (direction: 'up' | 'down') =>
    startTransition(async () => {
      await moveCourse(courseId, direction);
      router.refresh();
    });

  return (
    <div className="flex shrink-0">
      <button type="button" aria-label={`Move ${title} up`} disabled={isPending || isFirst} onClick={() => move('up')} className={iconButton}>
        <ArrowUp className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" aria-label={`Move ${title} down`} disabled={isPending || isLast} onClick={() => move('down')} className={iconButton}>
        <ArrowDown className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
