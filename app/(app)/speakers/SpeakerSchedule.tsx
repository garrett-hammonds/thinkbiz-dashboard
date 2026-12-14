'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CalendarOff,
  Loader2,
  Mic,
  RotateCcw,
  UserRoundPen,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {
  excludeSpeaker,
  includeSpeaker,
  reorderSpeakers,
  resetSpeakerDate,
  setSpeakerSkip,
  swapSpeakerDate,
} from '@/app/actions/speakers';
import { RotationOrderList } from './RotationOrderList';
import { Modal } from '@/components/Modal';
import HeadshotImage from '@/components/HeadshotImage';

interface Member {
  id: string;
  name: string;
  firstName: string | null;
  headshot: string | null;
  company: string | null;
}

interface Entry {
  date: string;
  member: Member | null;
  skipped: boolean;
  skipNote: string | null;
  changed: boolean;
}

function dateLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function monthLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function Avatar({ member, size = 40 }: { member: Member; size?: number }) {
  const style = { width: size, height: size };
  return (
    <HeadshotImage
      src={member.headshot}
      alt=""
      style={style}
      className="flex-shrink-0 rounded-full object-cover"
      fallback={
        <span
          style={style}
          className="flex flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary"
        >
          {initials(member.name)}
        </span>
      }
    />
  );
}

export function SpeakerSchedule({
  entries,
  order,
  excluded,
  viewerId,
  canManage,
  today,
  meetingDaySet,
}: {
  entries: Entry[];
  order: Member[];
  excluded: Member[];
  viewerId: string;
  canManage: boolean;
  today: string;
  meetingDaySet: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingExclude, setPendingExclude] = useState<Member | null>(null);
  const [pendingSkip, setPendingSkip] = useState<Entry | null>(null);
  const [skipNote, setSkipNote] = useState('');
  const [pendingChange, setPendingChange] = useState<Entry | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<{ success: boolean; message?: string }>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      const result = await fn();
      if (!result.success) setError(result.message || 'Something went wrong. Try again.');
      router.refresh();
    } catch {
      setError('Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  }

  const firstMeeting = entries.find((e) => !e.skipped)?.date ?? null;
  // Meeting date for each rotation position (position i = i-th real meeting).
  const slotDates = entries.filter((e) => !e.skipped).map((e) => e.date);
  // Each member's next date in the schedule shown (changed dates included).
  const nextDates: Record<string, string> = {};
  for (const e of entries) {
    if (e.member && !e.skipped && !(e.member.id in nextDates)) nextDates[e.member.id] = e.date;
  }
  // A member's next date other than `date` (where they go in a trade).
  function otherDateFor(memberId: string, date: string): string | null {
    return entries.find((e) => !e.skipped && e.member?.id === memberId && e.date !== date)?.date ?? null;
  }
  const myNext = entries.find((e) => e.member?.id === viewerId);

  // Group the schedule by month for easier scanning.
  const groups: { month: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const month = monthLabel(e.date);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.items.push(e);
    else groups.push({ month, items: [e] });
  }

  return (
    <div className="flex flex-col gap-6">
      {canManage && !meetingDaySet && (
        <div className="rounded-xl border border-accent/40 bg-accent/10 p-4 text-sm text-gray-900">
          Your club does not have a meeting day set yet, so these dates may be off. Set it on the{' '}
          <Link href="/dashboard/attendance" className="font-semibold text-primary underline">
            Attendance
          </Link>{' '}
          page.
        </div>
      )}

      {myNext && (
        <div className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
          <Mic className="h-5 w-5 flex-shrink-0 text-primary" aria-hidden="true" />
          <p className="text-sm text-gray-900">
            {myNext.date === firstMeeting ? (
              <>
                <span className="font-semibold">You are presenting at the next meeting</span> ({dateLabel(myNext.date)}).
              </>
            ) : (
              <>
                Your next featured presentation is <span className="font-semibold">{dateLabel(myNext.date)}</span>.
              </>
            )}
          </p>
        </div>
      )}

      {error && (
        <p className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {entries.length === 0 ? (
        <div className="rounded-xl border border-gray-100 bg-white p-10 text-center text-muted-foreground shadow-card">
          No one is in the presenter rotation yet. Active club members are added automatically.
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card">
          {groups.map((g) => (
            <div key={g.month}>
              <h2 className="border-b border-gray-100 bg-muted/60 px-5 py-2 text-xs font-bold uppercase tracking-wide text-gray-500">
                {g.month}
              </h2>
              <ul>
                {g.items.map((e) => {
                  const isNext = e.date === firstMeeting;
                  const isMe = e.member?.id === viewerId;
                  return (
                    <li
                      key={e.date}
                      className={`flex items-center gap-3 border-b border-gray-50 px-3 py-3 last:border-0 sm:gap-4 sm:px-5 ${
                        isMe ? 'bg-primary/5' : ''
                      }`}
                    >
                      <div className="w-14 flex-shrink-0 text-sm font-semibold text-gray-700 sm:w-24">
                        {dateLabel(e.date)}
                      </div>
                      {e.skipped ? (
                        <div className="flex min-w-0 flex-1 items-center gap-2 text-sm text-gray-500">
                          <CalendarOff className="h-4 w-4" aria-hidden="true" />
                          No meeting{e.skipNote ? ` · ${e.skipNote}` : ''}
                        </div>
                      ) : e.member ? (
                        <Link
                          href={`/directory/${e.member.id}`}
                          className="group flex min-w-0 flex-1 items-center gap-3"
                        >
                          <Avatar member={e.member} />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2 font-semibold text-foreground group-hover:text-primary">
                              {e.member.name}
                              {isMe && (
                                <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-white">You</span>
                              )}
                              {isNext && (
                                <span className="whitespace-nowrap rounded-full bg-accent/30 px-2 py-0.5 text-xs font-bold text-gray-900">
                                  Next meeting
                                </span>
                              )}
                              {e.changed && (
                                <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">
                                  Changed
                                </span>
                              )}
                            </span>
                            {e.member.company && (
                              <span className="block truncate text-sm text-gray-500">{e.member.company}</span>
                            )}
                          </span>
                        </Link>
                      ) : (
                        <div className="flex-1 text-sm text-gray-400">Unassigned</div>
                      )}
                      {canManage && e.date >= today && (
                        <div className="flex-shrink-0">
                          {e.skipped ? (
                            <button
                              type="button"
                              onClick={() => run(`unskip-${e.date}`, () => setSpeakerSkip(e.date, false))}
                              disabled={!!busy}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
                            >
                              {busy === `unskip-${e.date}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              Meeting is on
                            </button>
                          ) : (
                            <div className="flex flex-col items-stretch gap-1.5 sm:flex-row sm:items-center">
                            <button
                              type="button"
                              onClick={() => {
                                setPick(null);
                                setPendingChange(e);
                              }}
                              disabled={!!busy || order.length < 2}
                              title="Change who presents on this date"
                              aria-label={`Change who presents on ${dateLabel(e.date)}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
                            >
                              <UserRoundPen className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Change</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSkipNote('');
                                setPendingSkip(e);
                              }}
                              disabled={!!busy}
                              title="Mark this date as no meeting"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
                            >
                              <CalendarOff className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">No meeting</span>
                            </button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}

      {canManage && (
        <section className="rounded-xl border border-gray-100 bg-white p-5 shadow-card">
          <h2 className="text-lg font-bold text-foreground">Rotation order</h2>
          <p className="mt-1 text-sm text-gray-500">
            To put a specific member on a specific date, use Change on that date in the schedule
            above. The two members trade dates and both are notified.
            The list repeats from the top, and the person at the top presents at the next meeting. The
            day after each meeting the list moves up on its own. New members join at the end
            automatically. When a member leaves the club, everyone after them moves up one week, and
            both the member who moves into that week and the club directors are notified right away.
            Each presenter gets a reminder during the week they present. If you change who presents
            this week after that reminder went out, the new presenter is reminded and the old one is
            told they are off.
          </p>
          <RotationOrderList
            order={order}
            slotDates={slotDates}
            nextDates={nextDates}
            disabled={!!busy}
            onSave={async (ids) => {
              const result = await reorderSpeakers(ids);
              router.refresh();
              return result;
            }}
            onExclude={(m) => {
              const full = order.find((o) => o.id === m.id);
              if (full) setPendingExclude(full);
            }}
          />

          {excluded.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm font-bold text-foreground">Not in the rotation</h3>
              <ul className="mt-2 divide-y divide-gray-50">
                {excluded.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-2">
                    <Avatar member={m} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm text-gray-700">{m.name}</span>
                    <button
                      type="button"
                      onClick={() => run(`add-${m.id}`, () => includeSpeaker(m.id))}
                      disabled={!!busy}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-white px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-60"
                    >
                      {busy === `add-${m.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="h-3.5 w-3.5" />
                      )}
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {pendingExclude && (
        <Modal title="Take out of the rotation?" onClose={() => !busy && setPendingExclude(null)}>
          <p className="text-sm leading-relaxed text-gray-600">
            <span className="font-semibold text-foreground">{pendingExclude.name}</span> will no longer be
            scheduled to present. Everyone after them moves up one week, and the member who takes their
            next date is notified. You can add them back at any time.
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setPendingExclude(null)}
              disabled={!!busy}
              className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={async () => {
                const m = pendingExclude;
                await run(`out-${m.id}`, () => excludeSpeaker(m.id));
                setPendingExclude(null);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserMinus className="h-4 w-4" />}
              Take out
            </button>
          </div>
        </Modal>
      )}

      {pendingChange && (() => {
        const e = pendingChange;
        const current = e.member;
        const picked = pick ? order.find((m) => m.id === pick) ?? null : null;
        const pickedOther = picked ? otherDateFor(picked.id, e.date) : null;
        return (
          <Modal
            title={`Who presents on ${dateLabel(e.date)}?`}
            onClose={() => !busy && setPendingChange(null)}
          >
            <p className="text-sm leading-relaxed text-gray-600">
              Pick a member. They trade dates with{' '}
              <span className="font-semibold text-foreground">{current?.name ?? 'the current presenter'}</span>, so
              everyone still presents once and the rest of the schedule stays the same. Both members are
              notified.
            </p>
            <ul className="mt-4 max-h-72 divide-y divide-gray-50 overflow-y-auto rounded-lg border border-gray-100">
              {order.map((m) => {
                const isCurrent = m.id === current?.id;
                const selected = pick === m.id;
                const next = otherDateFor(m.id, e.date);
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      disabled={isCurrent || !!busy}
                      onClick={() => setPick(m.id)}
                      aria-pressed={selected}
                      className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors disabled:cursor-default ${
                        selected ? 'bg-primary/10' : isCurrent ? 'bg-muted/60' : 'hover:bg-muted'
                      }`}
                    >
                      <Avatar member={m} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-foreground">{m.name}</span>
                        <span className="block text-xs text-gray-500">
                          {isCurrent ? 'Presenting on this date' : next ? `Now presents ${dateLabel(next)}` : 'Next turn is later'}
                        </span>
                      </span>
                      {selected && <span className="text-xs font-bold text-primary">Selected</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {picked && (
              <p className="mt-4 rounded-lg bg-muted/60 px-3 py-2 text-sm text-gray-700">
                <span className="font-semibold text-foreground">{picked.name}</span> presents on {dateLabel(e.date)}.
                {current && (
                  <>
                    {' '}
                    <span className="font-semibold text-foreground">{current.name}</span> takes{' '}
                    {pickedOther ? dateLabel(pickedOther) : `${picked.firstName || picked.name}'s next turn`}.
                  </>
                )}
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              {e.changed ? (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={async () => {
                    await run(`reset-${e.date}`, () => resetSpeakerDate(e.date));
                    setPendingChange(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4" />
                  Undo this change
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setPendingChange(null)}
                  disabled={!!busy}
                  className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!!busy || !picked}
                  onClick={async () => {
                    if (!picked) return;
                    await run(`change-${e.date}`, () => swapSpeakerDate(e.date, picked.id));
                    setPendingChange(null);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-secondary disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRoundPen className="h-4 w-4" />}
                  Change presenter
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {pendingSkip && (
        <Modal title="No meeting on this date?" onClose={() => !busy && setPendingSkip(null)}>
          <p className="text-sm leading-relaxed text-gray-600">
            Mark <span className="font-semibold text-foreground">{dateLabel(pendingSkip.date)}</span> as no
            meeting.{' '}
            {pendingSkip.member
              ? `${pendingSkip.member.name} and everyone after them move back one week, so nobody loses their turn.`
              : ''}
          </p>
          <label htmlFor="skip-note" className="mt-4 block text-sm font-semibold text-gray-700">
            Reason (optional)
          </label>
          <input
            id="skip-note"
            type="text"
            value={skipNote}
            maxLength={120}
            onChange={(ev) => setSkipNote(ev.target.value)}
            placeholder="Holiday"
            className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setPendingSkip(null)}
              disabled={!!busy}
              className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={async () => {
                const e = pendingSkip;
                await run(`skip-${e.date}`, () => setSpeakerSkip(e.date, true, skipNote));
                setPendingSkip(null);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-secondary disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarOff className="h-4 w-4" />}
              Mark no meeting
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
