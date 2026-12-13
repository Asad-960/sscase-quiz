import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export type UserRole = "student" | "teacher" | "admin";

export type UserProfile = {
  id: string;
  full_name: string;
  roll_no: string;
  university: string;
  email: string;
  role: UserRole;
  department?: string;
  employee_id?: string;
  phone?: string;
  created_at: string;
};

export type SubjectRecord = {
  id: string;
  teacher_id: string | null;
  course_code: string;
  title: string;
  section: string;
  description: string;
  invite_code: string;
  is_invite_active: boolean;
  created_at: string;
  teacher_name?: string;
  enrolled_count?: number;
  quiz_count?: number;
};

export type SubjectEnrollmentRecord = {
  id: string;
  subject_id: string;
  student_id: string;
  enrolled_at: string;
  student?: UserProfile;
  completed_quizzes?: number;
};

export type QuestionItem = {
  question: string;
  options: string[];
  correctAnswer: string;
  explanation?: string;
};

export type QuizSettings = {
  questionCount: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  oneAtATime: boolean;
  timerMinutes: number;
  showReviewAfterSubmit: boolean;
  trackTabSwitches: boolean;
  allowRetakes: boolean;
  allowExplanation?: boolean;
  allowResume?: boolean;
  fullscreenBlurShield?: boolean;
};

export type QuizRecord = {
  id: string;
  subject_id: string | null;
  teacher_id: string | null;
  title: string;
  course_code: string;
  admin_code: string;
  is_active: boolean;
  opens_at: string | null;
  closes_at: string | null;
  questions: QuestionItem[];
  settings: QuizSettings;
  created_at: string;
  attempt_count?: number;
  question_pool_size?: number;
};

export type SanitizedQuestion = {
  displayIndex: number;
  qIndex: number;
  question: string;
  options: string[];
  hasExplanation: boolean;
};

export type GradedAnswer = {
  question: string;
  chosen: string;
  correct: string;
  isCorrect: boolean;
  explanation?: string;
};

export type AttemptRecord = {
  id: string;
  quiz_id: string;
  user_id: string;
  student_name: string;
  roll_no: string;
  university: string;
  status: "in_progress" | "completed";
  current_q: number;
  total_q: number;
  score: number;
  tab_switches: number;
  order_map?: number[];
  opt_orders?: number[][];
  responses?: number[];
  question_snapshot?: QuestionItem[] | null;
  revision?: number;
  expires_at?: string | null;
  answers: GradedAnswer[];
  started_at: string;
  submitted_at: string | null;
};
