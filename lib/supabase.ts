import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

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
  timerMinutes: number; // 0 = untimed
  showReviewAfterSubmit: boolean;
  trackTabSwitches: boolean;
}

export interface QuizRecord {
  id: string;
  title: string;
  admin_code: string;
  questions: QuestionItem[];
  settings: QuizSettings;
  created_at: string;
  expires_at: string;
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
  expires_at: string;
}