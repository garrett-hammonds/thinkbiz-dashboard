'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, GripVertical, Loader2, UserMinus } from 'lucide-react';
import HeadshotImage from '@/components/HeadshotImage';

export interface RotationMember {
  id: string;
  name: string;
  headshot: string | null;
}

type SaveResult = { success: boolean; message?: string };

interface DragState {
  id: string;
  from: number;
  // Insertion point in the original list, 0..n (the line is drawn before row `over`).
  over: number;
  pointerId: number;
  pointerY: number;
  offsetY: number;
  left: number;
  width: number;
  height: number;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function Avatar({ member }: { member: RotationMember }) {
  return (
    <HeadshotImage
      src={member.headshot}
      alt=""
      className="h-8 w-8 flex-shrink-0 rounded-full object-cover"
      fallback={
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
          {initials(member.name)}
        </span>
      }
    />
  );
}

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// The rotation order for directors and admins. Reorder by dragging the handle
// (mouse or touch), by keyboard (focus the handle, Enter or Space to pick up,
// arrow keys to move, Enter to drop, Escape to cancel), or with the arrow
// buttons. Every drop saves the whole order right away.
export function RotationOrderList({
  order,
  slotDates,
  nextDates,
  disabled,
  onSave,
  onExclude,
}: {
  order: RotationMember[];
  // slotDates[i] is the meeting date for position i (within the schedule window).
  slotDates: string[];
  // Each member's actual next date (includes dates a director changed).
  nextDates: Record<string, string>;
  disabled: boolean;
  onSave: (ids: string[]) => Promise<SaveResult>;
  onExclude: (member: RotationMember) => void;
}) {
  const [items, setItems] = useState(order);
  const [drag, setDrag] = useState<DragState | null>(null);
  // Keyboard "picked up" item, plus the order to restore on Escape.
  const [grabbed, setGrabbed] = useState<{ id: string; original: RotationMember[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const handleRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusAfterRender = useRef<string | null>(null);

  // Follow the server's order whenever it changes and nobody is mid-move
  // (adjusting state during render, as React recommends over an effect).
  const orderKey = order.map((m) => m.id).join(',');
  const [syncedKey, setSyncedKey] = useState(orderKey);
  if (orderKey !== syncedKey && !drag && !grabbed && !saving) {
    setSyncedKey(orderKey);
    setItems(order);
  }

  useEffect(() => {
    if (!focusAfterRender.current) return;
    handleRefs.current.get(focusAfterRender.current)?.focus();
    focusAfterRender.current = null;
  });

  useEffect(() => {
    if (status?.kind !== 'ok') return;
    const t = setTimeout(() => setStatus(null), 3000);
    return () => clearTimeout(t);
  }, [status]);

  const busy = disabled || saving;
  const n = items.length;
  // While the order is being edited, dates follow the new positions; otherwise
  // show each member's real next date (a director may have changed some).
  const edited = items.map((m) => m.id).join(',') !== orderKey;
  const dateFor = (i: number): string | null =>
    edited ? slotDates[i] ?? null : nextDates[items[i]?.id ?? ''] ?? null;

  async function save(next: RotationMember[], previous: RotationMember[], focusId?: string) {
    if (next.map((m) => m.id).join(',') === previous.map((m) => m.id).join(',')) return;
    setItems(next);
    setSaving(true);
    setStatus(null);
    if (focusId) focusAfterRender.current = focusId;
    try {
      const result = await onSave(next.map((m) => m.id));
      if (result.success) {
        setStatus({ kind: 'ok', text: 'New order saved' });
        setAnnouncement('New order saved.');
      } else {
        setItems(previous);
        setStatus({ kind: 'error', text: result.message || 'Could not save the new order. Try again.' });
        setAnnouncement(result.message || 'Could not save the new order.');
      }
    } catch {
      setItems(previous);
      setStatus({ kind: 'error', text: 'Could not save the new order. Try again.' });
    } finally {
      setSaving(false);
    }
  }

  // ── Pointer drag (mouse, pen and touch) ──────────────────────────────────
  function insertionIndex(pointerY: number): number {
    let idx = 0;
    for (const m of items) {
      const el = rowRefs.current.get(m.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (pointerY > r.top + r.height / 2) idx += 1;
    }
    return idx;
  }

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>, member: RotationMember, index: number) {
    if (busy || grabbed) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const row = rowRefs.current.get(member.id);
    if (!row) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = row.getBoundingClientRect();
    setStatus(null);
    setDrag({
      id: member.id,
      from: index,
      over: index,
      pointerId: e.pointerId,
      pointerY: e.clientY,
      offsetY: e.clientY - r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    });
  }

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    // Scroll the page when dragging near the top or bottom edge.
    const edge = 60;
    if (e.clientY < edge) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 12);
    setDrag({ ...drag, pointerY: e.clientY, over: insertionIndex(e.clientY) });
  }

  function finishDrag(e: React.PointerEvent<HTMLButtonElement>, cancel: boolean) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const { from, over, id } = drag;
    setDrag(null);
    if (cancel) return;
    const to = over > from ? over - 1 : over;
    if (to !== from) void save(moveItem(items, from, to), items, id);
  }

  // ── Keyboard ──────────────────────────────────────────────────────────────
  function onHandleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, member: RotationMember, index: number) {
    if (busy || drag) return;
    const isGrabbed = grabbed?.id === member.id;

    if (!isGrabbed) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setGrabbed({ id: member.id, original: items });
        setStatus(null);
        setAnnouncement(
          `Picked up ${member.name}, position ${index + 1} of ${n}. Use the up and down arrow keys to move, Enter to drop, Escape to cancel.`,
        );
      }
      return;
    }

    let to: number | null = null;
    if (e.key === 'ArrowUp') to = Math.max(0, index - 1);
    else if (e.key === 'ArrowDown') to = Math.min(n - 1, index + 1);
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = n - 1;

    if (to !== null) {
      e.preventDefault();
      if (to !== index) {
        focusAfterRender.current = member.id;
        setItems(moveItem(items, index, to));
        const date = dateFor(to);
        setAnnouncement(`${member.name}, position ${to + 1} of ${n}${date ? `, presents ${shortDate(date)}` : ''}.`);
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const original = grabbed!.original;
      setGrabbed(null);
      setAnnouncement(`Dropped ${member.name} at position ${index + 1} of ${n}.`);
      void save(items, original, member.id);
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      focusAfterRender.current = member.id;
      setItems(grabbed!.original);
      setGrabbed(null);
      setAnnouncement(`Move canceled. ${member.name} is back where they were.`);
    }
  }

  // Drop line: shown only where a drop would change the order.
  const lineBefore =
    drag && drag.over !== drag.from && drag.over !== drag.from + 1 ? drag.over : null;
  const dragged = drag ? items.find((m) => m.id === drag.id) ?? null : null;

  return (
    <div>
      <p id="rotation-order-help" className="mt-1 text-sm text-gray-500">
        Drag a member by the handle to change who presents when, or focus the handle and press Enter,
        then the arrow keys, then Enter again. Changes save right away.
      </p>

      <ol className="relative mt-4" aria-describedby="rotation-order-help">
        {items.map((m, i) => {
          const date = dateFor(i);
          const isDragging = drag?.id === m.id;
          const isGrabbed = grabbed?.id === m.id;
          return (
            <li
              key={m.id}
              ref={(el) => {
                if (el) rowRefs.current.set(m.id, el);
                else rowRefs.current.delete(m.id);
              }}
              className="relative py-1"
            >
              {lineBefore === i && <DropLine position="top" />}
              {lineBefore === n && i === n - 1 && <DropLine position="bottom" />}
              <div
                className={`flex items-center gap-2 rounded-xl border px-1.5 py-2 transition-colors sm:gap-3 sm:px-2 ${
                  isDragging
                    ? 'border-dashed border-gray-300 bg-white opacity-50'
                    : isGrabbed
                      ? 'border-primary bg-primary/5 shadow-md ring-2 ring-primary/30'
                      : 'border-gray-100 bg-white'
                }`}
              >
                <button
                  type="button"
                  ref={(el) => {
                    if (el) handleRefs.current.set(m.id, el);
                    else handleRefs.current.delete(m.id);
                  }}
                  aria-label={`Reorder ${m.name}, position ${i + 1} of ${n}`}
                  aria-pressed={isGrabbed}
                  aria-roledescription="sortable item"
                  aria-describedby="rotation-order-help"
                  disabled={busy && !isGrabbed}
                  onPointerDown={(e) => onPointerDown(e, m, i)}
                  onPointerMove={onPointerMove}
                  onPointerUp={(e) => finishDrag(e, false)}
                  onPointerCancel={(e) => finishDrag(e, true)}
                  onKeyDown={(e) => onHandleKeyDown(e, m, i)}
                  onBlur={() => {
                    if (grabbed?.id === m.id && !focusAfterRender.current) {
                      setItems(grabbed.original);
                      setGrabbed(null);
                    }
                  }}
                  className={`flex-shrink-0 touch-none rounded-lg p-1.5 text-gray-400 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                  } ${isGrabbed ? 'text-primary' : ''}`}
                >
                  <GripVertical className="h-5 w-5" aria-hidden="true" />
                </button>
                <span className="w-5 flex-shrink-0 text-right text-sm font-semibold text-gray-400 sm:w-6">{i + 1}</span>
                <Avatar member={m} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">{m.name}</span>
                  <span className="block text-xs text-gray-500">
                    {date && date === slotDates[0] ? (
                      <span className="font-semibold text-gray-900">Next meeting · {shortDate(date)}</span>
                    ) : date ? (
                      shortDate(date)
                    ) : (
                      'Later'
                    )}
                  </span>
                </span>
                <div className="flex flex-shrink-0 items-center gap-1">
                  {/* Phones drag by the handle; the arrows stay on wider screens. */}
                  <span className="hidden items-center gap-1 sm:flex">
                  <IconButton
                    label={`Move ${m.name} earlier`}
                    disabled={busy || !!grabbed || i === 0}
                    onClick={() => save(moveItem(items, i, i - 1), items)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </IconButton>
                  <IconButton
                    label={`Move ${m.name} later`}
                    disabled={busy || !!grabbed || i === n - 1}
                    onClick={() => save(moveItem(items, i, i + 1), items)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </IconButton>
                  </span>
                  <IconButton
                    label={`Take ${m.name} out of the rotation`}
                    disabled={busy || !!grabbed}
                    onClick={() => onExclude(m)}
                    danger
                  >
                    <UserMinus className="h-4 w-4" />
                  </IconButton>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {/* The card that follows the pointer while dragging. */}
      {drag && dragged && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 flex items-center gap-3 rounded-xl border border-primary bg-white px-2 py-2 shadow-xl ring-2 ring-primary/20"
          style={{ top: drag.pointerY - drag.offsetY, left: drag.left, width: drag.width, height: drag.height - 8 }}
        >
          <span className="p-1.5 text-primary">
            <GripVertical className="h-5 w-5" />
          </span>
          <Avatar member={dragged} />
          <span className="truncate text-sm font-semibold text-foreground">{dragged.name}</span>
        </div>
      )}

      <div className="mt-3 min-h-[2rem]" aria-hidden={!status}>
        {saving ? (
          <span className="inline-flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Saving
          </span>
        ) : status?.kind === 'ok' ? (
          <span className="inline-flex items-center gap-2 rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-700">
            <CheckCircle2 className="h-4 w-4" /> {status.text}
          </span>
        ) : status?.kind === 'error' ? (
          <span className="rounded-lg bg-red-50 px-3 py-1 text-sm text-red-700" role="alert">
            {status.text}
          </span>
        ) : null}
      </div>

      <p className="sr-only" aria-live="assertive" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}

function DropLine({ position }: { position: 'top' | 'bottom' }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 right-0 z-10 flex items-center ${
        position === 'top' ? '-top-[3px]' : '-bottom-[3px]'
      }`}
    >
      <span className="h-2.5 w-2.5 rounded-full bg-primary" />
      <span className="h-0.5 flex-1 bg-primary" />
      <span className="h-2.5 w-2.5 rounded-full bg-primary" />
    </span>
  );
}

function IconButton({
  label,
  disabled,
  danger,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`rounded-lg p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
        danger ? 'text-gray-400 hover:bg-red-50 hover:text-red-600' : 'text-gray-500 hover:bg-muted hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}
