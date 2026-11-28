'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { submitQuizAttempt } from '@/app/actions/lms';
import type { QuizAnswers, QuizQuestion, QuizResult } from '@/lib/lms/types';

// A quiz: a numbered form, then a marked result.
//
// The questions arrive without their answers. Submitting sends the member's
// choices to the server, which grades them and returns which options were
// right — so there is nothing to find in the page before submitting.
// Members can retake a quiz as many times as they like.
export function QuizRunner({
  unitId,
  questions,
  passMark,
  bestScore,
  alreadyPassed,
  onPassed,
}: {
  unitId: string;
  questions: QuizQuestion[];
  passMark: number;
  bestScore: number | null;
  alreadyPassed: boolean;
  onPassed: () => void;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<QuizAnswers>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (questions.length === 0) {
    return <p className="text-muted-foreground">This quiz has no questions yet.</p>;
  }

  const answeredCount = questions.filter((q) => (answers[q.id] || []).length > 0).length;
  const allAnswered = answeredCount === questions.length;

  const choose = (question: QuizQuestion, optionId: string, checked: boolean) => {
    setAnswers((prev) => {
      const current = prev[question.id] || [];
      const next =
        question.kind === 'single'
          ? [optionId]
          : checked
            ? [...current, optionId]
            : current.filter((id) => id !== optionId);
      return { ...prev, [question.id]: next };
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await submitQuizAttempt(unitId, answers);
      if (!res.success || !res.result) {
        setError(res.message || 'Could not submit your answers. Please try again.');
        return;
      }
      setResult(res.result);
      if (res.result.passed) onPassed();
      router.refresh();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const retry = () => {
    setAnswers({});
    setResult(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const byQuestion = new Map(result?.questions.map((r) => [r.questionId, r]));

  return (
    <div>
      {result ? (
        <div
          role="status"
          className={`rounded-xl border-l-4 p-5 ${
            result.passed ? 'border-primary bg-primary/5' : 'border-accent bg-accent/10'
          }`}
        >
          <p className="text-2xl font-bold leading-snug text-foreground">
            {result.passed ? 'You passed' : 'Not quite yet'} — {result.scorePct}%
          </p>
          <p className="mt-1 text-gray-700">
            {result.correctCount} of {result.total} correct. You need {result.passMark}% to pass.
            {!result.passed && ' Review the answers below, then try again — there is no limit on attempts.'}
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg border-2 border-primary px-5 py-2.5 font-semibold text-primary transition-colors hover:bg-primary hover:text-white"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {result.passed ? 'Retake quiz' : 'Try again'}
          </button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {questions.length} {questions.length === 1 ? 'question' : 'questions'} · {passMark}% to pass · unlimited attempts
          {bestScore !== null && (
            <>
              {' '}
              · Your best score: <strong className="text-foreground">{bestScore}%</strong>
              {alreadyPassed ? ' (passed)' : ''}
            </>
          )}
        </p>
      )}

      <form onSubmit={submit} className="mt-8 space-y-10">
        {questions.map((question, index) => {
          const marked = byQuestion.get(question.id);
          const selected = marked ? marked.selectedOptionIds : answers[question.id] || [];
          return (
            <fieldset key={question.id} disabled={!!result || isPending} className="min-w-0">
              <legend className="flex gap-3 text-lg font-semibold leading-snug text-foreground">
                <span className="shrink-0">{index + 1}.</span>
                <span>
                  {question.prompt}
                  {question.kind === 'multiple' && (
                    <span className="mt-1 block text-sm font-normal text-muted-foreground">
                      Select all that apply.
                    </span>
                  )}
                </span>
              </legend>

              {marked && (
                <p
                  className={`mt-3 inline-flex sm:ml-8 items-center gap-1.5 text-sm font-semibold ${
                    marked.correct ? 'text-primary' : 'text-destructive'
                  }`}
                >
                  {marked.correct ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                  )}
                  {marked.correct ? 'Correct' : 'Incorrect'}
                </p>
              )}

              <div className="mt-4 space-y-3 sm:ml-8">
                {question.options.map((option) => {
                  const isSelected = selected.includes(option.id);
                  const isAnswer = marked?.correctOptionIds.includes(option.id) ?? false;
                  const tone = !marked
                    ? isSelected
                      ? 'border-primary bg-primary/5'
                      : 'border-gray-200 hover:border-gray-300'
                    : isAnswer
                      ? 'border-primary bg-primary/5'
                      : isSelected
                        ? 'border-destructive bg-destructive/5'
                        : 'border-gray-200';
                  return (
                    <label
                      key={option.id}
                      className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors ${tone}`}
                    >
                      <input
                        type={question.kind === 'single' ? 'radio' : 'checkbox'}
                        name={`q-${question.id}`}
                        value={option.id}
                        checked={isSelected}
                        onChange={(e) => choose(question, option.id, e.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-primary)]"
                      />
                      <span className="leading-relaxed text-gray-900">
                        {option.label}
                        {marked && isAnswer && (
                          <span className="ml-2 text-sm font-semibold text-primary">Correct answer</span>
                        )}
                        {marked && isSelected && !isAnswer && (
                          <span className="ml-2 text-sm font-semibold text-destructive">Your answer</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>

              {marked?.explanation && (
                <p className="mt-4 rounded-lg bg-muted sm:ml-8 px-4 py-3 text-sm leading-relaxed text-gray-700">
                  {marked.explanation}
                </p>
              )}
            </fieldset>
          );
        })}

        {!result && (
          <div>
            {error && (
              <p role="alert" className="mb-3 text-sm font-medium text-destructive">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!allAnswered || isPending}
              aria-busy={isPending}
              className="w-full rounded-lg bg-primary px-6 py-3 font-semibold text-white transition-colors duration-200 hover:bg-secondary focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {isPending ? 'Marking…' : 'Submit answers'}
            </button>
            {!allAnswered && (
              <p className="mt-3 text-sm text-muted-foreground">
                {answeredCount} of {questions.length} answered
              </p>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
