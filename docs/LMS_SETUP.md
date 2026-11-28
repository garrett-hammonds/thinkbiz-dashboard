# Learn (courses) setup

Learn is the member course area: courses split into modules, with video,
reading and quiz units, progress tracking and private notes. It runs inside
this app, so it appears in the mobile apps automatically (they load this
dashboard by URL). No store release is needed.

| Area | Path | Who |
|---|---|---|
| Course catalog and player | `/learn` | Every member |
| Course builder | `/dashboard/courses` | Admins (`members.is_admin`) |
| Progress reports | `/dashboard/learning` | Admins and club directors |

Every published course is open to every member. There are no prices, tiers or
per-course purchases, and nothing in Learn asks a member to pay.

## 1. Apply the migration

Run `supabase/migrations/20261128000100_lms.sql` in the Supabase SQL editor (or
`supabase db push`). It is safe to run more than once. It creates:

- the `lms_*` tables and their row-level security policies;
- the public `course-images` storage bucket for cover images (2 MB, images
  only, admin upload). If the SQL role cannot create buckets you will see a
  notice; create a public bucket named `course-images` by hand instead.

No new environment variables are needed.

## 2. Build a course

1. Open **Courses** in the sidebar, type a title and choose **New course**.
2. Fill in the details and upload a cover image (optional).
3. Add modules, then add units to each module:
   - **Video**: paste a YouTube or Vimeo link. Set the video to *Unlisted* on
     the host so it only plays for people with the link.
   - **Reading**: write the text in Markdown; use **Preview** to check it.
   - **Quiz**: set the pass mark (default 80%), then add questions, options and
     the correct answers. Members can retake a quiz as often as they like.
4. Use the arrows to reorder modules and units.
5. Choose **Preview** to see the course as a member will, then **Publish**.
   Publishing is refused if the course is empty, a video has no link, a reading
   has no text, or a quiz question has no correct answer.

A draft is visible only to admins. Unpublishing hides a course again without
losing any member progress.

## 3. Jump around, or take in order

Each course has a **Members must take this course in order** switch in its
details.

- **Off (default):** members can open any unit at any time.
- **On:** a unit opens only when every unit before it is complete. Later units
  show a lock in the contents list, and opening a locked unit's link sends the
  member to the unit they are up to. A video counts as complete when it has
  played to the end, a reading when the member marks it complete, and a quiz
  when it is passed.

The rule is enforced on the server (`lib/lms/progress.ts` `isUnitUnlocked`,
used by the unit page and by `app/actions/lms.ts`), not only in the UI.
Turning the switch on later keeps everyone's existing progress. Admins are
never locked, so they can preview any unit.

## How it fits together

- **Data access:** `utils/supabase/lms.ts` (members and content) and
  `utils/supabase/lmsReports.ts` (club reports).
- **Writes:** `app/actions/lms.ts` (progress, quiz attempts, notes) and
  `app/actions/lmsAdmin.ts` (course builder).
- **Quiz answers** live in `lms_quiz_options`, which members cannot read. The
  server sends questions without answers and grades submissions itself.
- **Progress and quiz attempts** can only be written by the server actions, so
  a member cannot mark a unit complete or record a pass from the browser.
- **Notes** are private to the member who wrote them.
- **Video** is embedded from YouTube / Vimeo; `next.config.ts` allows those
  hosts in the Content Security Policy.
