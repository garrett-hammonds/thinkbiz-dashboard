'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowLeft, ArrowUp, Eye, Plus, Trash2, X } from 'lucide-react';
import { saveUnit, type QuizDraftQuestion } from '@/app/actions/lmsAdmin';
import { ReadingBody } from '@/components/learn/ReadingBody';
import { durationInputValue } from '@/lib/lms/format';
import { embedUrl, parseVideoUrl } from '@/lib/lms/video';
import type { QuestionKind, QuizQuestionWithAnswers, Unit } from '@/lib/lms/types';
import { Notice, type NoticeState } from './Notice';
import { cardClass, hintClass, iconButton, inputClass, labelClass, outlineButton, primaryButton } from './fields';

interface DraftOption {
  key: string;
  label: string;
  isCorrect: boolean;
}

interface DraftQuestion {
  key: string;
  prompt: string;
  kind: QuestionKind;
  explanation: string;
  options: DraftOption[];
}

let nextKey = 0;
const key = () => `k${++nextKey}`;

const blankQuestion = (): DraftQuestion => ({
  key: key(),
  prompt: '',
  kind: 'single',
  explanation: '',
  options: [
    { key: key(), label: '', isCorrect: true },
    { key: key(), label: '', isCorrect: false },
  ],
});

const TYPE_LABEL = { video: 'Video', reading: 'Reading', quiz: 'Quiz' } as const;

// Edits one unit. The fields depend on its type:
//   video   — a YouTube / Vimeo link, with a live preview
//   reading — Markdown, with a preview
//   quiz    — a pass mark and the questions
export function UnitEditor({
  courseId,
  courseTitle,
  unit,
  initialQuestions,
}: {
  courseId: string;
  courseTitle: string;
  unit: Unit;
  initialQuestions: QuizQuestionWithAnswers[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const [title, setTitle] = useState(unit.title);
  const [duration, setDuration] = useState(durationInputValue(unit.duration_seconds));
  const [videoUrl, setVideoUrl] = useState(unit.video_url ?? '');
  const [bodyMd, setBodyMd] = useState(unit.body_md ?? '');
  const [showPreview, setShowPreview] = useState(false);
  const [passMark, setPassMark] = useState(String(unit.pass_mark));
  const [questions, setQuestions] = useState<DraftQuestion[]>(() =>
    initialQuestions.map((q) => ({
      key: key(),
      prompt: q.prompt,
      kind: q.kind,
      explanation: q.explanation ?? '',
      options: q.options.map((o) => ({ key: key(), label: o.label, isCorrect: o.is_correct })),
    })),
  );

  const parsedVideo = parseVideoUrl(videoUrl);
  const backHref = `/dashboard/courses/${courseId}`;

  const patchQuestion = (qKey: string, patch: (q: DraftQuestion) => DraftQuestion) =>
    setQuestions((prev) => prev.map((q) => (q.key === qKey ? patch(q) : q)));

  const moveQuestion = (index: number, delta: number) =>
    setQuestions((prev) => {
      const next = [...prev];
      const to = index + delta;
      if (to < 0 || to >= next.length) return prev;
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });

  const setKind = (qKey: string, kind: QuestionKind) =>
    patchQuestion(qKey, (q) => {
      if (kind === 'multiple') return { ...q, kind };
      // Back to "pick one": keep only the first correct answer.
      const first = q.options.findIndex((o) => o.isCorrect);
      return { ...q, kind, options: q.options.map((o, i) => ({ ...o, isCorrect: i === Math.max(first, 0) })) };
    });

  const setCorrect = (qKey: string, oKey: string, checked: boolean) =>
    patchQuestion(qKey, (q) => ({
      ...q,
      options: q.options.map((o) =>
        q.kind === 'single' ? { ...o, isCorrect: o.key === oKey } : o.key === oKey ? { ...o, isCorrect: checked } : o,
      ),
    }));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    startTransition(async () => {
      const payload: QuizDraftQuestion[] = questions.map((q) => ({
        prompt: q.prompt,
        kind: q.kind,
        explanation: q.explanation,
        options: q.options.map((o) => ({ label: o.label, isCorrect: o.isCorrect })),
      }));
      const res = await saveUnit(unit.id, {
        title,
        duration,
        videoUrl,
        bodyMd,
        passMark: Number(passMark),
        questions: payload,
      });
      setNotice({
        tone: res.success ? 'success' : 'error',
        text: res.message || (res.success ? 'Unit saved.' : 'Could not save the unit.'),
      });
      if (res.success) router.refresh();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  return (
    <form onSubmit={save} className="space-y-6">
      <div>
        <Link href={backHref} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-secondary">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {courseTitle}
        </Link>
        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <span className="inline-flex items-center rounded-full bg-secondary/10 px-3 py-0.5 text-sm font-medium text-secondary">
              {TYPE_LABEL[unit.type]}
            </span>
            <h1 className="mt-3 text-3xl font-black leading-tight tracking-tight text-foreground">Edit unit</h1>
          </div>
          <Link href={`/learn/${courseId}/${unit.id}`} className={`${outlineButton} w-full sm:w-auto`}>
            <Eye className="h-4 w-4" aria-hidden="true" />
            Preview
          </Link>
        </div>
      </div>

      <Notice notice={notice} />

      <div className={cardClass}>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="unit-title" className={labelClass}>Title</label>
            <input id="unit-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className={inputClass} />
          </div>
          {unit.type !== 'quiz' && (
            <div>
              <label htmlFor="unit-duration" className={labelClass}>
                {unit.type === 'video' ? 'Video length' : 'Reading time'}
              </label>
              <input id="unit-duration" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="3:26" inputMode="numeric" className={inputClass} />
              <p className={hintClass}>Minutes:seconds. Optional.</p>
            </div>
          )}
        </div>

        {unit.type === 'video' && (
          <div className="mt-5">
            <label htmlFor="unit-video" className={labelClass}>YouTube or Vimeo link</label>
            <input
              id="unit-video"
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=…"
              maxLength={500}
              className={inputClass}
            />
            <p className={hintClass}>
              Paste the link to the video. Set it to Unlisted on YouTube or Vimeo so it only plays for people with the
              link.
            </p>
            {videoUrl.trim() &&
              (parsedVideo ? (
                <div className="mt-4 aspect-video w-full max-w-xl overflow-hidden rounded-lg bg-black">
                  <iframe
                    key={`${parsedVideo.provider}-${parsedVideo.id}`}
                    src={embedUrl(parsedVideo)}
                    title="Video preview"
                    className="h-full w-full"
                    allow="encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              ) : (
                <p role="alert" className="mt-2 text-sm font-medium text-destructive">
                  That doesn&apos;t look like a YouTube or Vimeo video link.
                </p>
              ))}
          </div>
        )}

        {unit.type === 'reading' && (
          <div className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="unit-body" className="text-sm font-semibold text-foreground">Reading</label>
              <button type="button" onClick={() => setShowPreview((v) => !v)} className="min-h-11 px-2 text-sm font-semibold text-primary hover:text-secondary">
                {showPreview ? 'Edit' : 'Preview'}
              </button>
            </div>
            {showPreview ? (
              <div className="min-h-[12rem] rounded-lg border border-gray-200 p-4">
                {bodyMd.trim() ? <ReadingBody markdown={bodyMd} /> : <p className="text-muted-foreground">Nothing to preview yet.</p>}
              </div>
            ) : (
              <textarea
                id="unit-body"
                value={bodyMd}
                onChange={(e) => setBodyMd(e.target.value)}
                rows={18}
                className={`${inputClass} font-mono text-base`}
                placeholder={'## A heading\n\nWrite the reading here.\n\n- A bullet point\n- **Bold** and *italic* text\n- [A link](https://example.com)'}
              />
            )}
            <p className={hintClass}>
              Formatting uses Markdown: <code>## Heading</code>, <code>**bold**</code>, <code>- list item</code>,{' '}
              <code>[link text](https://…)</code>.
            </p>
          </div>
        )}

        {unit.type === 'quiz' && (
          <div className="mt-5 max-w-xs">
            <label htmlFor="unit-pass" className={labelClass}>Pass mark (%)</label>
            <input id="unit-pass" type="number" min={1} max={100} value={passMark} onChange={(e) => setPassMark(e.target.value)} required className={inputClass} />
            <p className={hintClass}>Members can retake the quiz as often as they like.</p>
          </div>
        )}
      </div>

      {unit.type === 'quiz' && (
        <div className="space-y-6">
          {questions.map((q, index) => (
            <fieldset key={q.key} className={cardClass}>
              <legend className="sr-only">Question {index + 1}</legend>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-semibold leading-normal text-foreground">Question {index + 1}</h2>
                <div className="-mr-2 flex items-center">
                  <button type="button" aria-label={`Move question ${index + 1} up`} disabled={index === 0} onClick={() => moveQuestion(index, -1)} className={iconButton}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={`Move question ${index + 1} down`} disabled={index === questions.length - 1} onClick={() => moveQuestion(index, 1)} className={iconButton}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-gray-200" />
                  <button type="button" aria-label={`Delete question ${index + 1}`} onClick={() => setQuestions((prev) => prev.filter((x) => x.key !== q.key))} className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-5">
                <label htmlFor={`prompt-${q.key}`} className={labelClass}>Question</label>
                <textarea id={`prompt-${q.key}`} value={q.prompt} onChange={(e) => patchQuestion(q.key, (x) => ({ ...x, prompt: e.target.value }))} rows={2} maxLength={5000} className={inputClass} />
              </div>

              <div className="mt-5">
                <label htmlFor={`kind-${q.key}`} className={labelClass}>Answer type</label>
                <select id={`kind-${q.key}`} value={q.kind} onChange={(e) => setKind(q.key, e.target.value as QuestionKind)} className={`${inputClass} sm:w-auto`}>
                  <option value="single">One correct answer</option>
                  <option value="multiple">Select all that apply</option>
                </select>
              </div>

              <div className="mt-5">
                <span className={labelClass}>
                  Options — tick the correct {q.kind === 'single' ? 'answer' : 'answers'}
                </span>
                <ul className="space-y-3">
                  {q.options.map((o, optionIndex) => (
                    <li key={o.key} className="flex items-center gap-1">
                      {/* 44px hit area around the 20px control. */}
                      <label className="-ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type={q.kind === 'single' ? 'radio' : 'checkbox'}
                          name={`correct-${q.key}`}
                          checked={o.isCorrect}
                          onChange={(e) => setCorrect(q.key, o.key, e.target.checked)}
                          aria-label={`Option ${optionIndex + 1} is correct`}
                          className="h-5 w-5 accent-[var(--color-primary)]"
                        />
                      </label>
                      <input
                        value={o.label}
                        onChange={(e) =>
                          patchQuestion(q.key, (x) => ({
                            ...x,
                            options: x.options.map((y) => (y.key === o.key ? { ...y, label: e.target.value } : y)),
                          }))
                        }
                        aria-label={`Option ${optionIndex + 1} text`}
                        placeholder={`Option ${optionIndex + 1}`}
                        maxLength={500}
                        className={`${inputClass} min-w-0 flex-1`}
                      />
                      <button
                        type="button"
                        aria-label={`Remove option ${optionIndex + 1}`}
                        disabled={q.options.length <= 2}
                        onClick={() => patchQuestion(q.key, (x) => ({ ...x, options: x.options.filter((y) => y.key !== o.key) }))}
                        className={iconButton}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {q.options.length < 8 && (
                  <button
                    type="button"
                    onClick={() => patchQuestion(q.key, (x) => ({ ...x, options: [...x.options, { key: key(), label: '', isCorrect: false }] }))}
                    className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary hover:text-secondary"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add option
                  </button>
                )}
              </div>

              <div className="mt-5">
                <label htmlFor={`explain-${q.key}`} className={labelClass}>Explanation (optional)</label>
                <textarea id={`explain-${q.key}`} value={q.explanation} onChange={(e) => patchQuestion(q.key, (x) => ({ ...x, explanation: e.target.value }))} rows={2} maxLength={5000} className={inputClass} />
                <p className={hintClass}>Shown with the result, after a member submits the quiz.</p>
              </div>
            </fieldset>
          ))}

          <button type="button" onClick={() => setQuestions((prev) => [...prev, blankQuestion()])} className={outlineButton}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add question
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <button type="submit" disabled={isPending} aria-busy={isPending} className={primaryButton}>
          {isPending ? 'Saving…' : 'Save unit'}
        </button>
        <Link href={backHref} className="rounded-lg px-4 py-2.5 font-semibold text-gray-600 hover:bg-muted">
          Back to course
        </Link>
      </div>
    </form>
  );
}
