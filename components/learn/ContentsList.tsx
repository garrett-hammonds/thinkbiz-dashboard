'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronDown, Circle, Lock } from 'lucide-react';
import { unitMeta } from '@/lib/lms/format';
import type { ModuleOutline } from '@/lib/lms/types';

// The course contents: collapsible modules, each unit with a completion mark.
// Used on the course page and under the unit player.
//
// `lockedIds` is worked out on the server (lib/lms/progress.ts isUnitUnlocked).
// It is empty unless the admin set the course to be taken in order, so in the
// default case every row is a link and members can jump to any unit.
export function ContentsList({
  courseId,
  modules,
  completedIds,
  lockedIds,
  currentUnitId,
}: {
  courseId: string;
  modules: ModuleOutline[];
  completedIds: string[];
  lockedIds: string[];
  currentUnitId?: string;
}) {
  const completed = new Set(completedIds);
  const locked = new Set(lockedIds);
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (modules.length === 0) {
    return <p className="px-1 py-6 text-muted-foreground">This course has no content yet.</p>;
  }

  return (
    <div className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card">
      {modules.map((module, index) => {
        const isOpen = !closed.has(module.id);
        const done = module.units.filter((u) => completed.has(u.id)).length;
        const panelId = `module-${module.id}`;
        return (
          <section key={module.id}>
            <h3>
              <button
                type="button"
                onClick={() => toggle(module.id)}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className="flex w-full items-center justify-between gap-4 px-4 py-5 text-left transition-colors hover:bg-slate-50 sm:px-5"
              >
                <span>
                  <span className="block text-lg font-semibold leading-snug text-foreground">
                    {index + 1}. {module.title}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {done} of {module.units.length} complete
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-5 w-5 shrink-0 text-gray-500 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </h3>
            {isOpen && (
              <ul id={panelId} className="pb-3">
                {module.units.length === 0 && (
                  <li className="px-5 py-3 text-sm text-muted-foreground">No units yet.</li>
                )}
                {module.units.map((unit) => {
                  const isDone = completed.has(unit.id);
                  const isLocked = locked.has(unit.id);
                  const isCurrent = unit.id === currentUnitId;
                  const body = (
                    <>
                      <span className="mt-0.5 shrink-0">
                        {isDone ? (
                          <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden="true" />
                        ) : isLocked ? (
                          <Lock className="h-5 w-5 text-gray-400" aria-hidden="true" />
                        ) : isCurrent ? (
                          <Circle className="h-5 w-5 fill-foreground text-foreground" aria-hidden="true" />
                        ) : (
                          <Circle className="h-5 w-5 text-gray-400" aria-hidden="true" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={`block leading-snug ${isLocked ? 'text-gray-400' : 'text-foreground'} ${isCurrent ? 'font-semibold' : ''}`}
                        >
                          {unit.title}
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          {isLocked ? 'Complete the previous unit first' : unitMeta(unit)}
                        </span>
                        <span className="sr-only">
                          {isDone ? ' (completed)' : isLocked ? ' (locked)' : isCurrent ? ' (current unit)' : ''}
                        </span>
                      </span>
                    </>
                  );
                  const rowClass = `flex min-h-12 items-start gap-3 px-4 py-3 sm:px-5 ${isCurrent ? 'bg-muted' : ''}`;
                  return (
                    <li key={unit.id}>
                      {isLocked ? (
                        <div className={rowClass} aria-disabled="true">
                          {body}
                        </div>
                      ) : (
                        <Link
                          href={`/learn/${courseId}/${unit.id}`}
                          aria-current={isCurrent ? 'page' : undefined}
                          className={`${rowClass} transition-colors hover:bg-slate-50 focus-visible:outline-primary`}
                        >
                          {body}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
