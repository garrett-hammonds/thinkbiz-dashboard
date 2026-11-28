'use client';

import { useCallback, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import { markUnitComplete, saveVideoPosition } from '@/app/actions/lms';
import { VideoPlayer } from './VideoPlayer';
import { QuizRunner } from './QuizRunner';
import { NotesPanel } from './NotesPanel';
import type { ParsedVideo } from '@/lib/lms/video';
import type { Note, QuizQuestion, UnitType } from '@/lib/lms/types';

// How often the playback position is written while a video plays.
const SAVE_EVERY_MS = 15000;

// The interactive part of a unit page: the video / reading / quiz itself, the
// completion state, previous / next, and the Notes and Contents tabs.
//
// `mustFinishFirst` is true when the admin set the course to be taken in order
// (and the viewer is not an admin previewing). Then "next" stays locked until
// this unit is complete, and a video cannot be ticked off by hand before it
// has played through. The server enforces the same rule; this is the UI for it.
export function UnitExperience({
  courseId,
  unit,
  meta,
  video,
  startSeconds,
  questions,
  bestScore,
  alreadyPassed,
  initiallyComplete,
  mustFinishFirst,
  previousId,
  nextId,
  notes,
  contents,
  children,
}: {
  courseId: string;
  unit: { id: string; type: UnitType; title: string; passMark: number };
  meta: string;
  video: ParsedVideo | null;
  startSeconds: number;
  questions: QuizQuestion[];
  bestScore: number | null;
  alreadyPassed: boolean;
  initiallyComplete: boolean;
  mustFinishFirst: boolean;
  previousId: string | null;
  nextId: string | null;
  notes: Note[];
  // Server-rendered course contents list.
  contents: React.ReactNode;
  // Server-rendered reading body (reading units).
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [completed, setCompleted] = useState(initiallyComplete);
  const [videoEnded, setVideoEnded] = useState(false);
  const [playerUnavailable, setPlayerUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'notes' | 'contents'>('notes');
  const [isPending, startTransition] = useTransition();

  const videoSeconds = useRef<number | null>(null);
  const lastSaved = useRef(0);
  const completing = useRef(false);

  const complete = useCallback(() => {
    if (completing.current) return;
    completing.current = true;
    setError(null);
    startTransition(async () => {
      const res = await markUnitComplete(unit.id);
      completing.current = false;
      if (!res.success) {
        setError(res.message || 'Could not save your progress. Please try again.');
        return;
      }
      setCompleted(true);
      router.refresh();
    });
  }, [router, unit.id]);

  const onTime = useCallback(
    (seconds: number) => {
      videoSeconds.current = seconds;
      const now = Date.now();
      if (now - lastSaved.current < SAVE_EVERY_MS) return;
      lastSaved.current = now;
      void saveVideoPosition(unit.id, seconds);
    },
    [unit.id],
  );

  const onEnded = useCallback(() => {
    setVideoEnded(true);
    if (!completed) complete();
  }, [complete, completed]);

  const onUnavailable = useCallback(() => setPlayerUnavailable(true), []);

  const canGoNext = !mustFinishFirst || completed;
  // In an in-order course a video is completed by watching it. The manual
  // button only appears once it has ended, or if we cannot tell (the player
  // script did not load), so nobody is left unable to progress.
  const showManualComplete =
    unit.type !== 'quiz' &&
    !completed &&
    (unit.type === 'reading' || !mustFinishFirst || videoEnded || playerUnavailable);

  const nextHref = nextId ? `/learn/${courseId}/${nextId}` : `/learn/${courseId}`;
  const nextLabel = nextId ? 'Next' : 'Back to course';

  return (
    <>
      {unit.type === 'video' &&
        (video ? (
          <VideoPlayer
            video={video}
            title={unit.title}
            startSeconds={startSeconds}
            onTime={onTime}
            onEnded={onEnded}
            onUnavailable={onUnavailable}
          />
        ) : (
          <div className="flex aspect-video w-full items-center justify-center bg-secondary px-6 text-center text-white sm:rounded-xl">
            This video isn&apos;t available yet.
          </div>
        ))}

      <div className="px-4 sm:px-0">
        <div className="mt-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-snug text-foreground sm:text-3xl">{unit.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{meta}</p>
          </div>
          {completed && (
            <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-3 py-0.5 text-sm font-medium text-primary">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Completed
            </span>
          )}
        </div>

        {unit.type === 'reading' && <div className="mt-6">{children}</div>}

        {unit.type === 'quiz' && (
          <div className="mt-4">
            <QuizRunner
              unitId={unit.id}
              questions={questions}
              passMark={unit.passMark}
              bestScore={bestScore}
              alreadyPassed={alreadyPassed}
              onPassed={() => setCompleted(true)}
            />
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        {/* Complete / previous / next */}
        <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-gray-200 pt-5">
          {previousId && (
            <Link
              href={`/learn/${courseId}/${previousId}`}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 font-semibold text-primary transition-colors hover:bg-primary/10"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Previous
            </Link>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {showManualComplete && (
              <button
                type="button"
                onClick={complete}
                disabled={isPending}
                aria-busy={isPending}
                className="inline-flex items-center gap-2 rounded-lg border-2 border-primary px-5 py-2.5 font-semibold text-primary transition-colors hover:bg-primary hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {isPending ? 'Saving…' : 'Mark complete'}
              </button>
            )}
            {canGoNext ? (
              <Link
                href={nextHref}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-2.5 font-semibold text-white transition-colors hover:bg-secondary focus-visible:outline-primary"
              >
                {nextLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg bg-gray-200 px-6 py-2.5 font-semibold text-gray-500"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Next
              </span>
            )}
          </div>
          {!canGoNext && (
            <p className="w-full text-right text-sm text-muted-foreground">
              {unit.type === 'quiz'
                ? 'Pass this quiz to unlock the next unit.'
                : unit.type === 'video'
                  ? 'Watch this video to the end to unlock the next unit.'
                  : 'Mark this reading complete to unlock the next unit.'}
            </p>
          )}
        </div>

        {/* Notes / Contents */}
        <div className="mt-8">
          <div role="tablist" aria-label="Unit tools" className="flex border-b border-gray-200">
            {(
              [
                { id: 'notes', label: `Notes${notes.length ? ` (${notes.length})` : ''}` },
                { id: 'contents', label: 'Contents' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`unit-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`unit-panel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`-mb-px flex-1 border-b-[3px] px-4 py-3 text-sm font-semibold uppercase tracking-wide transition-colors sm:flex-none sm:px-8 ${
                  tab === t.id
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-gray-500 hover:text-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="unit-panel-notes" aria-labelledby="unit-tab-notes" hidden={tab !== 'notes'} className="pt-5">
            <NotesPanel
              unitId={unit.id}
              initialNotes={notes}
              getVideoSeconds={unit.type === 'video' ? () => videoSeconds.current : undefined}
            />
          </div>
          <div role="tabpanel" id="unit-panel-contents" aria-labelledby="unit-tab-contents" hidden={tab !== 'contents'} className="pt-5">
            {contents}
          </div>
        </div>
      </div>

      {/* Round "next" button, in thumb reach on phones. */}
      {canGoNext && nextId && (
        <Link
          href={nextHref}
          aria-label="Next unit"
          className="fixed right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-lg transition-colors hover:bg-secondary focus-visible:outline-primary lg:hidden"
          style={{ bottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
        >
          <ArrowRight className="h-6 w-6" aria-hidden="true" />
        </Link>
      )}
    </>
  );
}
