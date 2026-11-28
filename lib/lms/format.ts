import type { UnitSummary } from './types';

// "3m 26s", "45s", "1h 5m" — the short lengths shown beside each unit.
export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return rem > 0 && m < 10 ? `${m}m ${rem}s` : `${m}m`;
  return `${rem}s`;
}

// "1:05" / "1:02:07" — a position within a video.
export function formatTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rem}` : `${m}:${rem}`;
}

// The grey line under a unit title: "3m 26s video", "Reading · 4m", "2 questions".
export function unitMeta(unit: Pick<UnitSummary, 'type' | 'duration_seconds' | 'question_count'>): string {
  const length = formatDuration(unit.duration_seconds);
  if (unit.type === 'quiz') {
    const n = unit.question_count;
    return `Quiz · ${n} ${n === 1 ? 'question' : 'questions'}`;
  }
  if (unit.type === 'video') return length ? `${length} video` : 'Video';
  return length ? `Reading · ${length}` : 'Reading';
}

// Accepts "90", "1:30" or "1:02:30" from the course builder and returns seconds.
export function parseDurationInput(value: string | null | undefined): number | null {
  const raw = (value || '').trim();
  if (!raw) return null;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(raw)) return null;
  const parts = raw.split(':').map(Number);
  if (parts.length === 1) return parts[0] * 60; // a bare number is minutes
  return parts.reduce((total, part) => total * 60 + part, 0);
}

// The inverse, for pre-filling the field: 206 -> "3:26".
export function durationInputValue(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '';
  return formatTimestamp(seconds);
}
