'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import imageCompression from 'browser-image-compression';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  FileText,
  HelpCircle,
  Pencil,
  PlayCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { Modal } from '@/components/Modal';
import { CourseCover } from '@/components/learn/CourseCover';
import {
  createModule,
  createUnit,
  deleteCourse,
  deleteModule,
  deleteUnit,
  moveModule,
  moveUnit,
  renameModule,
  setCourseStatus,
  updateCourse,
} from '@/app/actions/lmsAdmin';
import { unitMeta } from '@/lib/lms/format';
import type { ActionResult, CourseOutline, ModuleOutline, UnitSummary, UnitType } from '@/lib/lms/types';
import { Notice, type NoticeState } from './Notice';
import { cardClass, hintClass, iconButton, inputClass, labelClass, outlineButton, primaryButton } from './fields';

const TYPE_ICON: Record<UnitType, typeof PlayCircle> = {
  video: PlayCircle,
  reading: FileText,
  quiz: HelpCircle,
};

type PendingDelete =
  | { kind: 'course' }
  | { kind: 'module'; module: ModuleOutline }
  | { kind: 'unit'; unit: UnitSummary };

// The admin course builder: course details, the "in order" switch, modules and
// units, and publishing. Each change is saved by its own server action and the
// page data is refreshed afterwards, so what is on screen is what is stored.
export function CourseBuilder({ course }: { course: CourseOutline }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  // Details form
  const [title, setTitle] = useState(course.title);
  const [summary, setSummary] = useState(course.summary ?? '');
  const [description, setDescription] = useState(course.description ?? '');
  const [instructorName, setInstructorName] = useState(course.instructor_name ?? '');
  const [instructorTitle, setInstructorTitle] = useState(course.instructor_title ?? '');
  const [coverUrl, setCoverUrl] = useState(course.cover_image_url ?? '');
  const [isSequential, setIsSequential] = useState(course.is_sequential);
  const [uploading, setUploading] = useState(false);

  const [newModule, setNewModule] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const isPublished = course.status === 'published';

  // Runs an action, shows its result, and reloads the server data.
  const run = (action: () => Promise<ActionResult>, onSuccess?: () => void) => {
    setNotice(null);
    startTransition(async () => {
      const res = await action();
      if (!res.success) {
        setNotice({ tone: 'error', text: res.message || 'Something went wrong. Please try again.' });
        return;
      }
      if (res.message) setNotice({ tone: 'success', text: res.message });
      onSuccess?.();
      router.refresh();
    });
  };

  const saveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    run(() =>
      updateCourse(course.id, {
        title,
        summary,
        description,
        instructorName,
        instructorTitle,
        coverImageUrl: coverUrl,
        isSequential,
      }),
    );
  };

  const uploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setNotice(null);
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.4,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
        fileType: 'image/webp',
      });
      const supabase = createClient();
      const path = `${course.id}/cover.webp`;
      const { error } = await supabase.storage
        .from('course-images')
        .upload(path, compressed, { upsert: true, contentType: 'image/webp' });
      if (error) throw error;
      const { data } = supabase.storage.from('course-images').getPublicUrl(path);
      // The path never changes, so add a version to get past the image cache.
      setCoverUrl(`${data.publicUrl}?v=${Date.now()}`);
      setNotice({ tone: 'success', text: 'Image uploaded. Save details to keep it.' });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not upload the image.' });
    } finally {
      setUploading(false);
    }
  };

  const confirmDelete = () => {
    const target = pendingDelete;
    if (!target) return;
    setPendingDelete(null);
    if (target.kind === 'course') {
      setNotice(null);
      startTransition(async () => {
        const res = await deleteCourse(course.id);
        if (!res.success) {
          setNotice({ tone: 'error', text: res.message || 'Could not delete the course.' });
          return;
        }
        router.push('/dashboard/courses');
      });
    } else if (target.kind === 'module') {
      run(() => deleteModule(target.module.id));
    } else {
      run(() => deleteUnit(target.unit.id));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/dashboard/courses"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:text-secondary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All courses
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-black leading-tight tracking-tight text-foreground sm:text-4xl">
              {course.title}
            </h1>
            <span
              className={`mt-2 inline-flex items-center rounded-full px-3 py-0.5 text-sm font-medium ${
                isPublished ? 'bg-primary/10 text-primary' : 'bg-accent/20 text-yellow-800'
              }`}
            >
              {isPublished ? 'Published' : 'Draft'}
            </span>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={`/learn/${course.id}`} className={outlineButton}>
              <Eye className="h-4 w-4" aria-hidden="true" />
              Preview
            </Link>
            <button
              type="button"
              disabled={isPending}
              onClick={() => run(() => setCourseStatus(course.id, !isPublished))}
              className={isPublished ? outlineButton : primaryButton}
            >
              {isPublished ? 'Unpublish' : 'Publish'}
            </button>
          </div>
        </div>
      </div>

      <Notice notice={notice} />

      {/* Details */}
      <form onSubmit={saveDetails} className={cardClass}>
        <h2 className="text-2xl font-bold leading-snug text-foreground">Course details</h2>
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-5">
            <div>
              <label htmlFor="course-title" className={labelClass}>Title</label>
              <input id="course-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className={inputClass} />
            </div>
            <div>
              <label htmlFor="course-summary" className={labelClass}>Summary</label>
              <textarea id="course-summary" value={summary} onChange={(e) => setSummary(e.target.value)} rows={2} maxLength={500} className={inputClass} />
              <p className={hintClass}>One or two lines, shown on the course card.</p>
            </div>
            <div>
              <label htmlFor="course-description" className={labelClass}>Description</label>
              <textarea id="course-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={6} maxLength={5000} className={inputClass} />
              <p className={hintClass}>Shown on the course Overview tab.</p>
            </div>
          </div>
          <div className="space-y-5">
            <div>
              <span className={labelClass}>Cover image</span>
              <CourseCover src={coverUrl || null} className="rounded-lg" />
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <label className={`${outlineButton} cursor-pointer`}>
                  {uploading ? 'Uploading…' : coverUrl ? 'Replace image' : 'Upload image'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadCover} disabled={uploading} className="sr-only" />
                </label>
                {coverUrl && (
                  <button type="button" onClick={() => setCoverUrl('')} className="min-h-11 px-2 text-sm font-semibold text-gray-600 hover:text-destructive">
                    Remove
                  </button>
                )}
              </div>
              <p className={hintClass}>Landscape works best (16:9).</p>
            </div>
            <div>
              <label htmlFor="instructor-name" className={labelClass}>Instructor name</label>
              <input id="instructor-name" value={instructorName} onChange={(e) => setInstructorName(e.target.value)} maxLength={100} className={inputClass} />
            </div>
            <div>
              <label htmlFor="instructor-title" className={labelClass}>Instructor title</label>
              <input id="instructor-title" value={instructorTitle} onChange={(e) => setInstructorTitle(e.target.value)} maxLength={200} className={inputClass} />
            </div>
          </div>
        </div>

        <div className="mt-6 rounded-lg bg-muted p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={isSequential}
              onChange={(e) => setIsSequential(e.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-primary)]"
            />
            <span>
              <span className="block font-semibold text-foreground">Members must take this course in order</span>
              <span className="block text-sm text-gray-700">
                {isSequential
                  ? 'On: each unit unlocks only when the one before it is complete. Members cannot skip ahead.'
                  : 'Off: members can open any unit at any time and jump around the course.'}
              </span>
            </span>
          </label>
        </div>

        <button type="submit" disabled={isPending || uploading} className={`${primaryButton} mt-6`}>
          {isPending ? 'Saving…' : 'Save details'}
        </button>
      </form>

      {/* Contents */}
      <section className={cardClass}>
        <h2 className="text-2xl font-bold leading-snug text-foreground">Modules and units</h2>
        <p className={hintClass}>
          Modules split the course into sections. Each unit is a video, a reading or a quiz. Use the arrows to reorder.
        </p>

        <div className="mt-6 space-y-6">
          {course.modules.map((module, moduleIndex) => (
            <div key={module.id} className="rounded-lg border border-gray-200">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-200 bg-slate-50 px-4 py-3">
                {renaming?.id === module.id ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(() => renameModule(module.id, renaming.title), () => setRenaming(null));
                    }}
                  >
                    <label htmlFor={`rename-${module.id}`} className="sr-only">Module title</label>
                    <input
                      id={`rename-${module.id}`}
                      value={renaming.title}
                      onChange={(e) => setRenaming({ id: module.id, title: e.target.value })}
                      maxLength={200}
                      autoFocus
                      className={`${inputClass} min-w-[12rem] flex-1`}
                    />
                    <button type="submit" disabled={isPending} className={primaryButton}>Save</button>
                    <button type="button" onClick={() => setRenaming(null)} className="min-h-11 px-3 font-semibold text-gray-600">Cancel</button>
                  </form>
                ) : (
                  <>
                    <h3 className="w-full min-w-0 text-lg font-semibold leading-snug text-foreground sm:w-auto sm:flex-1">
                      {moduleIndex + 1}. {module.title}
                    </h3>
                    <div className="-mr-2 ml-auto flex shrink-0 items-center">
                      <button type="button" aria-label={`Rename module ${module.title}`} onClick={() => setRenaming({ id: module.id, title: module.title })} className={iconButton}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button type="button" aria-label={`Move module ${module.title} up`} disabled={isPending || moduleIndex === 0} onClick={() => run(() => moveModule(module.id, 'up'))} className={iconButton}>
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button type="button" aria-label={`Move module ${module.title} down`} disabled={isPending || moduleIndex === course.modules.length - 1} onClick={() => run(() => moveModule(module.id, 'down'))} className={iconButton}>
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-gray-200" />
                      <button type="button" aria-label={`Delete module ${module.title}`} onClick={() => setPendingDelete({ kind: 'module', module })} className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </div>

              <ul className="divide-y divide-gray-100">
                {module.units.length === 0 && (
                  <li className="px-4 py-4 text-sm text-muted-foreground">No units yet. Add the first one below.</li>
                )}
                {module.units.map((unit, unitIndex) => {
                  const Icon = TYPE_ICON[unit.type];
                  const editHref = `/dashboard/courses/${course.id}/units/${unit.id}`;
                  return (
                    <li key={unit.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                      <Icon className="h-5 w-5 shrink-0 text-secondary" aria-hidden="true" />
                      <Link href={editHref} className="min-w-0 flex-1 py-1 hover:text-secondary">
                        <span className="block break-words font-medium text-foreground">{unit.title}</span>
                        <span className="block text-sm text-muted-foreground">{unitMeta(unit)}</span>
                      </Link>
                      <div className="-mr-2 flex w-full shrink-0 items-center justify-end sm:w-auto">
                        <button type="button" aria-label={`Move ${unit.title} up`} disabled={isPending || unitIndex === 0} onClick={() => run(() => moveUnit(unit.id, 'up'))} className={iconButton}>
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button type="button" aria-label={`Move ${unit.title} down`} disabled={isPending || unitIndex === module.units.length - 1} onClick={() => run(() => moveUnit(unit.id, 'down'))} className={iconButton}>
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-gray-200" />
                        <button type="button" aria-label={`Delete ${unit.title}`} onClick={() => setPendingDelete({ kind: 'unit', unit })} className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <AddUnitForm
                moduleId={module.id}
                disabled={isPending}
                onCreated={(unitId) => router.push(`/dashboard/courses/${course.id}/units/${unitId}`)}
                onError={(text) => setNotice({ tone: 'error', text })}
              />
            </div>
          ))}
        </div>

        <form
          className="mt-6 flex flex-wrap gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => createModule(course.id, newModule), () => setNewModule(''));
          }}
        >
          <label htmlFor="new-module" className="sr-only">New module title</label>
          <input
            id="new-module"
            value={newModule}
            onChange={(e) => setNewModule(e.target.value)}
            maxLength={200}
            placeholder="New module title, e.g. Business Basics"
            className={`${inputClass} min-w-[12rem] flex-1`}
          />
          <button type="submit" disabled={isPending || !newModule.trim()} className={`${primaryButton} w-full sm:w-auto`}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add module
          </button>
        </form>
      </section>

      {/* Delete */}
      <section className={cardClass}>
        <h2 className="text-xl font-semibold leading-normal text-foreground">Delete course</h2>
        <p className={hintClass}>
          Removes the course, everything in it, and every member&apos;s progress and notes on it. To hide a course
          without losing anything, unpublish it instead.
        </p>
        <button
          type="button"
          onClick={() => setPendingDelete({ kind: 'course' })}
          className="mt-5 rounded-lg border-2 border-destructive px-5 py-2 font-semibold text-destructive transition-colors hover:bg-destructive hover:text-white"
        >
          Delete course
        </button>
      </section>

      {pendingDelete && (
        <Modal
          title={
            pendingDelete.kind === 'course'
              ? 'Delete this course?'
              : pendingDelete.kind === 'module'
                ? 'Delete this module?'
                : 'Delete this unit?'
          }
          onClose={() => setPendingDelete(null)}
        >
          <p className="text-gray-700">
            {pendingDelete.kind === 'course' && (
              <>“{course.title}” and all of its modules, units and member progress will be permanently deleted.</>
            )}
            {pendingDelete.kind === 'module' && (
              <>
                “{pendingDelete.module.title}” and its {pendingDelete.module.units.length}{' '}
                {pendingDelete.module.units.length === 1 ? 'unit' : 'units'} will be permanently deleted, along with
                members&apos; progress on them.
              </>
            )}
            {pendingDelete.kind === 'unit' && (
              <>“{pendingDelete.unit.title}” will be permanently deleted, along with members&apos; progress and notes on it.</>
            )}
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setPendingDelete(null)} className="min-h-11 rounded-lg px-4 py-2 font-semibold text-gray-600 hover:bg-muted">
              Cancel
            </button>
            <button type="button" onClick={confirmDelete} className="min-h-11 rounded-lg bg-destructive px-5 py-2 font-semibold text-white hover:opacity-90">
              Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AddUnitForm({
  moduleId,
  disabled,
  onCreated,
  onError,
}: {
  moduleId: string;
  disabled: boolean;
  onCreated: (unitId: string) => void;
  onError: (message: string) => void;
}) {
  const [type, setType] = useState<UnitType>('video');
  const [title, setTitle] = useState('');
  const [isPending, startTransition] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createUnit(moduleId, type, title);
      if (!res.success || !res.unitId) {
        onError(res.message || 'Could not add the unit.');
        return;
      }
      // Straight into the editor: a new unit has no video, text or questions yet.
      onCreated(res.unitId);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap gap-3 border-t border-gray-200 bg-slate-50 p-4">
      <label htmlFor={`type-${moduleId}`} className="sr-only">Unit type</label>
      <select id={`type-${moduleId}`} value={type} onChange={(e) => setType(e.target.value as UnitType)} className={`${inputClass} sm:w-auto`}>
        <option value="video">Video</option>
        <option value="reading">Reading</option>
        <option value="quiz">Quiz</option>
      </select>
      <label htmlFor={`title-${moduleId}`} className="sr-only">New unit title</label>
      <input
        id={`title-${moduleId}`}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={200}
        placeholder="New unit title"
        className={`${inputClass} min-w-[12rem] flex-1`}
      />
      <button type="submit" disabled={disabled || isPending || !title.trim()} className={`${outlineButton} w-full sm:w-auto`}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        {isPending ? 'Adding…' : 'Add unit'}
      </button>
    </form>
  );
}
