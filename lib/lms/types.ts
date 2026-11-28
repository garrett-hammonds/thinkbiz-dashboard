// Row and view-model types for the Learn area. Hand-written, like the rest of
// the app's data shapes (there are no generated Supabase types in this repo).

export type CourseStatus = 'draft' | 'published';
export type UnitType = 'video' | 'reading' | 'quiz';
export type QuestionKind = 'single' | 'multiple';

export interface Course {
  id: string;
  title: string;
  summary: string | null;
  description: string | null;
  cover_image_url: string | null;
  instructor_name: string | null;
  instructor_title: string | null;
  status: CourseStatus;
  // true = units must be completed in order; false = members can jump around.
  is_sequential: boolean;
  position: number;
  published_at: string | null;
}

export interface CourseModule {
  id: string;
  course_id: string;
  title: string;
  position: number;
}

export interface Unit {
  id: string;
  module_id: string;
  course_id: string;
  type: UnitType;
  title: string;
  position: number;
  duration_seconds: number | null;
  video_url: string | null;
  body_md: string | null;
  pass_mark: number;
}

// What the contents list needs for each unit: no body, no video link.
export interface UnitSummary {
  id: string;
  module_id: string;
  type: UnitType;
  title: string;
  position: number;
  duration_seconds: number | null;
  // Quiz units only.
  question_count: number;
}

export interface ModuleOutline extends CourseModule {
  units: UnitSummary[];
}

export interface CourseOutline extends Course {
  modules: ModuleOutline[];
}

export interface QuizOption {
  id: string;
  label: string;
}

// An option as the admin (and the grader) sees it.
export interface QuizOptionWithAnswer extends QuizOption {
  is_correct: boolean;
}

// A question as it is sent to a member: no answers.
export interface QuizQuestion {
  id: string;
  prompt: string;
  kind: QuestionKind;
  options: QuizOption[];
}

export interface QuizQuestionWithAnswers {
  id: string;
  prompt: string;
  kind: QuestionKind;
  explanation: string | null;
  options: QuizOptionWithAnswer[];
}

// { [questionId]: optionId[] }
export type QuizAnswers = Record<string, string[]>;

export interface QuestionResult {
  questionId: string;
  correct: boolean;
  selectedOptionIds: string[];
  correctOptionIds: string[];
  explanation: string | null;
}

export interface QuizResult {
  scorePct: number;
  passed: boolean;
  passMark: number;
  correctCount: number;
  total: number;
  questions: QuestionResult[];
}

export interface UnitProgress {
  unit_id: string;
  completed_at: string | null;
  last_position_seconds: number;
}

export interface Note {
  id: string;
  body: string;
  video_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface ActionResult {
  success: boolean;
  message?: string;
}
