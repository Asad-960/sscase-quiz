import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface UserProfile {
  id: string;
  full_name: string;
  roll_no: string;
  university: string;
  email: string;
  role: "student" | "admin";
  created_at: string;
}

export interface QuestionItem {
  question: string;
  options: string[];
  correctAnswer: string;
  explanation?: string;
}

export interface QuizSettings {
  questionCount: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  oneAtATime: boolean;
  timerMinutes: number;
  showReviewAfterSubmit: boolean;
  trackTabSwitches: boolean;
  allowRetakes: boolean;
}

export interface QuizRecord {
  id: string;
  title: string;
  course_code: string;
  admin_code: string;
  is_active: boolean;
  questions: QuestionItem[];
  settings: QuizSettings;
  created_by: string | null;
  created_at: string;
}

export interface GradedAnswer {
  question: string;
  chosen: string;
  correct: string;
  isCorrect: boolean;
  explanation?: string;
}

export interface AttemptRecord {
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
  answers: GradedAnswer[];
  started_at: string;
  submitted_at: string | null;
}