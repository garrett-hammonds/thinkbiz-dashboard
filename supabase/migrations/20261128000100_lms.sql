-- Learn: courses, modules, units (video / reading / quiz), progress and notes
--
-- The member-facing "Learn" area (/learn) and its admin course builder
-- (/dashboard/courses). Shape:
--
--   lms_courses ─< lms_modules ─< lms_units ─< lms_quiz_questions ─< lms_quiz_options
--
--   * A unit is a video (an embedded YouTube / Vimeo link), a reading
--     (Markdown) or a quiz (questions + options, with a pass mark).
--   * `lms_courses.is_sequential` is the admin's "must be taken in order"
--     switch. Off (the default), members can open any unit in any order. On,
--     a unit only opens once every unit before it is complete.
--   * There is deliberately no price, tier or entitlement column anywhere:
--     every published course is open to every member.
--
-- Per-member state:
--   * lms_unit_progress — one row per member per unit: where they got to in a
--     video and when they completed the unit.
--   * lms_quiz_attempts — every quiz submission, with its score.
--   * lms_notes         — a member's private notes on a unit.
--
-- Who can do what (RLS):
--   * Course content is readable by any signed-in member once the course is
--     published, and by admins always. Only admins write it.
--   * lms_quiz_options (which carries `is_correct`) is admin-only. The app
--     serves options to members through the service role with `is_correct`
--     stripped, and grades on the server, so the answers never reach a
--     browser before a quiz is submitted.
--   * Members can read their own progress and attempts but cannot write them:
--     those rows are written by server actions through the service role, after
--     the "in order" rule and the quiz grading have been applied. That is what
--     stops a member marking a locked unit complete, or recording a pass,
--     straight from the browser.
--   * Notes are the member's own rows, read and write.
--   * Directors' and admins' progress reports read through the service role
--     after a role check in code (same approach as the roster).
--
-- Apply via the Supabase SQL editor or `supabase db push`.
--
-- The to_regclass guard is intentional: Supabase preview branches spin up an
-- empty database with no baseline schema, so this migration must no-op there
-- instead of failing (same approach as 20260702000300_club_attendance.sql).

DO $mig$
BEGIN
  IF to_regclass('public.members') IS NULL THEN
    RAISE NOTICE 'lms migration skipped: baseline schema not present';
    RETURN;
  END IF;

  ------------------------------------------------------------------
  -- Content tables
  ------------------------------------------------------------------

  CREATE TABLE IF NOT EXISTS lms_courses (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title            text NOT NULL,
    -- One or two lines shown on the course card.
    summary          text,
    -- Longer text for the Overview tab.
    description      text,
    cover_image_url  text,
    instructor_name  text,
    instructor_title text,
    status           text NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'published')),
    -- true = units must be completed in order; false = members can jump around.
    is_sequential    boolean NOT NULL DEFAULT false,
    position         integer NOT NULL DEFAULT 0,
    published_at     timestamptz,
    created_by       uuid REFERENCES members(id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS lms_modules (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id  uuid NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
    title      text NOT NULL,
    position   integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS lms_modules_course_idx
    ON lms_modules (course_id, position);

  CREATE TABLE IF NOT EXISTS lms_units (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id        uuid NOT NULL REFERENCES lms_modules(id) ON DELETE CASCADE,
    -- Denormalised from the module so course-wide reads need no join.
    course_id        uuid NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
    type             text NOT NULL CHECK (type IN ('video', 'reading', 'quiz')),
    title            text NOT NULL,
    position         integer NOT NULL DEFAULT 0,
    -- Video length, or estimated reading time. NULL when unknown.
    duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    -- video: the YouTube / Vimeo link exactly as the admin pasted it.
    video_url        text,
    -- reading: Markdown.
    body_md          text,
    -- quiz: percentage needed to pass.
    pass_mark        integer NOT NULL DEFAULT 80 CHECK (pass_mark BETWEEN 0 AND 100),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS lms_units_course_idx ON lms_units (course_id);
  CREATE INDEX IF NOT EXISTS lms_units_module_idx ON lms_units (module_id, position);

  CREATE TABLE IF NOT EXISTS lms_quiz_questions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    unit_id     uuid NOT NULL REFERENCES lms_units(id) ON DELETE CASCADE,
    prompt      text NOT NULL,
    -- single = pick one; multiple = "select all that apply".
    kind        text NOT NULL DEFAULT 'single' CHECK (kind IN ('single', 'multiple')),
    -- Shown with the result, after the quiz is submitted.
    explanation text,
    position    integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS lms_quiz_questions_unit_idx
    ON lms_quiz_questions (unit_id, position);

  CREATE TABLE IF NOT EXISTS lms_quiz_options (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id uuid NOT NULL REFERENCES lms_quiz_questions(id) ON DELETE CASCADE,
    label       text NOT NULL,
    is_correct  boolean NOT NULL DEFAULT false,
    position    integer NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS lms_quiz_options_question_idx
    ON lms_quiz_options (question_id, position);

  ------------------------------------------------------------------
  -- Per-member tables
  ------------------------------------------------------------------

  CREATE TABLE IF NOT EXISTS lms_unit_progress (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id             uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    unit_id               uuid NOT NULL REFERENCES lms_units(id) ON DELETE CASCADE,
    course_id             uuid NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
    -- NULL while in progress (e.g. a half-watched video).
    completed_at          timestamptz,
    last_position_seconds integer NOT NULL DEFAULT 0,
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (member_id, unit_id)
  );

  CREATE INDEX IF NOT EXISTS lms_unit_progress_member_course_idx
    ON lms_unit_progress (member_id, course_id);
  CREATE INDEX IF NOT EXISTS lms_unit_progress_course_idx
    ON lms_unit_progress (course_id);

  CREATE TABLE IF NOT EXISTS lms_quiz_attempts (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id  uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    unit_id    uuid NOT NULL REFERENCES lms_units(id) ON DELETE CASCADE,
    course_id  uuid NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
    score_pct  integer NOT NULL CHECK (score_pct BETWEEN 0 AND 100),
    passed     boolean NOT NULL,
    -- { "<question id>": ["<option id>", ...] } as submitted.
    answers    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS lms_quiz_attempts_member_unit_idx
    ON lms_quiz_attempts (member_id, unit_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS lms_quiz_attempts_course_idx
    ON lms_quiz_attempts (course_id);

  CREATE TABLE IF NOT EXISTS lms_notes (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id     uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    unit_id       uuid NOT NULL REFERENCES lms_units(id) ON DELETE CASCADE,
    body          text NOT NULL,
    -- Where in the video the note was taken. NULL on readings and quizzes.
    video_seconds integer,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS lms_notes_member_unit_idx
    ON lms_notes (member_id, unit_id, created_at);

  ------------------------------------------------------------------
  -- Helper functions (SECURITY DEFINER so RLS policies can consult
  -- members without recursive policy evaluation; mirrors visitors)
  ------------------------------------------------------------------

  CREATE OR REPLACE FUNCTION lms_is_admin()
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT COALESCE(
      (SELECT is_admin FROM members WHERE auth_user_id = auth.uid() LIMIT 1),
      false
    );
  $fn$;

  -- The signed-in member's id, but only while they are an active member.
  CREATE OR REPLACE FUNCTION lms_member_id()
  RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT id FROM members
    WHERE auth_user_id = auth.uid() AND is_active = true
    LIMIT 1;
  $fn$;

  CREATE OR REPLACE FUNCTION lms_course_visible(c uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
    SELECT lms_is_admin() OR (
      lms_member_id() IS NOT NULL
      AND EXISTS (SELECT 1 FROM lms_courses WHERE id = c AND status = 'published')
    );
  $fn$;

  GRANT EXECUTE ON FUNCTION lms_is_admin(), lms_member_id(), lms_course_visible(uuid)
    TO authenticated;

  ------------------------------------------------------------------
  -- Row Level Security: content
  ------------------------------------------------------------------

  ALTER TABLE lms_courses        ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_modules        ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_units          ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_quiz_questions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_quiz_options   ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_unit_progress  ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_quiz_attempts  ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lms_notes          ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS lms_courses_select ON lms_courses;
  CREATE POLICY lms_courses_select ON lms_courses FOR SELECT TO authenticated
    USING (lms_is_admin() OR (status = 'published' AND lms_member_id() IS NOT NULL));

  DROP POLICY IF EXISTS lms_courses_write ON lms_courses;
  CREATE POLICY lms_courses_write ON lms_courses FOR ALL TO authenticated
    USING (lms_is_admin()) WITH CHECK (lms_is_admin());

  DROP POLICY IF EXISTS lms_modules_select ON lms_modules;
  CREATE POLICY lms_modules_select ON lms_modules FOR SELECT TO authenticated
    USING (lms_course_visible(course_id));

  DROP POLICY IF EXISTS lms_modules_write ON lms_modules;
  CREATE POLICY lms_modules_write ON lms_modules FOR ALL TO authenticated
    USING (lms_is_admin()) WITH CHECK (lms_is_admin());

  DROP POLICY IF EXISTS lms_units_select ON lms_units;
  CREATE POLICY lms_units_select ON lms_units FOR SELECT TO authenticated
    USING (lms_course_visible(course_id));

  DROP POLICY IF EXISTS lms_units_write ON lms_units;
  CREATE POLICY lms_units_write ON lms_units FOR ALL TO authenticated
    USING (lms_is_admin()) WITH CHECK (lms_is_admin());

  DROP POLICY IF EXISTS lms_quiz_questions_select ON lms_quiz_questions;
  CREATE POLICY lms_quiz_questions_select ON lms_quiz_questions FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM lms_units u
        WHERE u.id = unit_id AND lms_course_visible(u.course_id)
      )
    );

  DROP POLICY IF EXISTS lms_quiz_questions_write ON lms_quiz_questions;
  CREATE POLICY lms_quiz_questions_write ON lms_quiz_questions FOR ALL TO authenticated
    USING (lms_is_admin()) WITH CHECK (lms_is_admin());

  -- Admin-only in both directions: this table holds the answers.
  DROP POLICY IF EXISTS lms_quiz_options_admin ON lms_quiz_options;
  CREATE POLICY lms_quiz_options_admin ON lms_quiz_options FOR ALL TO authenticated
    USING (lms_is_admin()) WITH CHECK (lms_is_admin());

  ------------------------------------------------------------------
  -- Row Level Security: per-member
  ------------------------------------------------------------------

  -- Read-only for the member; written by server actions (service role).
  DROP POLICY IF EXISTS lms_unit_progress_select ON lms_unit_progress;
  CREATE POLICY lms_unit_progress_select ON lms_unit_progress FOR SELECT TO authenticated
    USING (member_id = lms_member_id() OR lms_is_admin());

  DROP POLICY IF EXISTS lms_quiz_attempts_select ON lms_quiz_attempts;
  CREATE POLICY lms_quiz_attempts_select ON lms_quiz_attempts FOR SELECT TO authenticated
    USING (member_id = lms_member_id() OR lms_is_admin());

  -- Notes are private to their author — not even admins read them.
  DROP POLICY IF EXISTS lms_notes_own ON lms_notes;
  CREATE POLICY lms_notes_own ON lms_notes FOR ALL TO authenticated
    USING (member_id = lms_member_id())
    WITH CHECK (member_id = lms_member_id());

  ------------------------------------------------------------------
  -- Public course-images bucket for course cover images
  ------------------------------------------------------------------

  BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
      INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      VALUES (
        'course-images',
        'course-images',
        true,
        2097152, -- 2 MB
        ARRAY['image/webp', 'image/jpeg', 'image/png']
      )
      ON CONFLICT (id) DO UPDATE
        SET public = EXCLUDED.public,
            file_size_limit = EXCLUDED.file_size_limit,
            allowed_mime_types = EXCLUDED.allowed_mime_types;

      -- Covers are served from the bucket's public URL; only admins upload,
      -- replace or remove them.
      DROP POLICY IF EXISTS course_images_admin ON storage.objects;
      CREATE POLICY course_images_admin ON storage.objects FOR ALL TO authenticated
        USING (bucket_id = 'course-images' AND lms_is_admin())
        WITH CHECK (bucket_id = 'course-images' AND lms_is_admin());
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'course-images bucket/policies not created (insufficient privilege); create the public bucket manually.';
  END;

END;
$mig$;
