'use client';

import { useState, useTransition } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { deleteNote, saveNote } from '@/app/actions/lms';
import { formatTimestamp } from '@/lib/lms/format';
import type { Note } from '@/lib/lms/types';

// A member's private notes on a unit. Only they can see them.
// On a video, a new note records where in the video it was taken.
export function NotesPanel({
  unitId,
  initialNotes,
  getVideoSeconds,
}: {
  unitId: string;
  initialNotes: Note[];
  // Set on video units: the current playback position, or null if unknown.
  getVideoSeconds?: () => number | null;
}) {
  const [notes, setNotes] = useState<Note[]>(initialNotes);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await saveNote({ unitId, body: draft, videoSeconds: getVideoSeconds?.() ?? null });
      if (!res.success || !res.note) {
        setError(res.message || 'Could not save your note.');
        return;
      }
      setNotes((prev) => [...prev, res.note!]);
      setDraft('');
    });
  };

  const update = (noteId: string) => {
    if (!editText.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await saveNote({ unitId, noteId, body: editText });
      if (!res.success || !res.note) {
        setError(res.message || 'Could not save your note.');
        return;
      }
      setNotes((prev) => prev.map((n) => (n.id === noteId ? res.note! : n)));
      setEditingId(null);
    });
  };

  const remove = (noteId: string) => {
    if (!window.confirm('Delete this note?')) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteNote(noteId);
      if (!res.success) {
        setError(res.message || 'Could not delete your note.');
        return;
      }
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
    });
  };

  return (
    <div>
      <form onSubmit={add}>
        <label htmlFor="new-note" className="sr-only">
          New note
        </label>
        <textarea
          id="new-note"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          maxLength={5000}
          placeholder="Write a note. Only you can see it."
          className="w-full rounded-lg border border-gray-300 px-4 py-3 text-base text-gray-900 placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        <button
          type="submit"
          disabled={isPending || !draft.trim()}
          className="mt-3 min-h-11 rounded-lg bg-primary px-5 py-2.5 font-semibold text-white transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
        >
          Save note
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      {notes.length > 0 && (
        <ul className="mt-6 space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded-lg border border-gray-100 bg-slate-50 p-4">
              {editingId === note.id ? (
                <div>
                  <label htmlFor={`edit-${note.id}`} className="sr-only">
                    Edit note
                  </label>
                  <textarea
                    id={`edit-${note.id}`}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={3}
                    maxLength={5000}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                  <div className="mt-3 flex gap-3">
                    <button
                      type="button"
                      onClick={() => update(note.id)}
                      disabled={isPending || !editText.trim()}
                      className="min-h-11 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-secondary disabled:opacity-60"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-11 rounded-lg px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    {note.video_seconds !== null && (
                      <span className="mb-1 inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                        At {formatTimestamp(note.video_seconds)}
                      </span>
                    )}
                    <p className="whitespace-pre-wrap break-words leading-relaxed text-gray-900">{note.body}</p>
                  </div>
                  <div className="-mr-2 -mt-2 flex shrink-0 gap-2">
                    <button
                      type="button"
                      aria-label="Edit note"
                      onClick={() => {
                        setEditingId(note.id);
                        setEditText(note.body);
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-200 hover:text-foreground"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete note"
                      onClick={() => remove(note.id)}
                      disabled={isPending}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
