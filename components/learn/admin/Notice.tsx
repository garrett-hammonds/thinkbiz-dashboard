import { AlertTriangle, CheckCircle2 } from 'lucide-react';

export interface NoticeState {
  tone: 'success' | 'error';
  text: string;
}

// Inline result of a course-builder action. Announced to screen readers.
export function Notice({ notice }: { notice: NoticeState | null }) {
  if (!notice) return null;
  const isError = notice.tone === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-lg border-l-4 px-4 py-3 text-sm text-foreground ${
        isError ? 'border-destructive bg-destructive/5' : 'border-primary bg-primary/5'
      }`}
    >
      {isError ? (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      )}
      <span>{notice.text}</span>
    </div>
  );
}
