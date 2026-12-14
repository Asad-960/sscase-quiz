"use server";

import type { AttemptRecord, QuestionItem, QuizRecord, QuizSettings } from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { reconstructAttemptAnswers } from "@/lib/quiz-engine";
import { authorizeTeacherOrAdmin } from "@/lib/server/auth";
import {
  publicAttempt,
  finalizeAttempt,
  finalizeExpiredAttempts,
  listQuizAttempts,
} from "@/lib/server/attempts";
import { matchesMonitorCode } from "@/lib/server/monitor-code";

export async function getMonitorSessionDataAction(payload: {
  quizId: string;
  accessToken?: string;
  monitorPasscode?: string;
  includeAnswers?: boolean;
}): Promise<{
  ok: boolean;
  locked?: boolean;
  canManage?: boolean;
  error?: string;
  quiz?: QuizRecord;
  attempts?: AttemptRecord[];
}> {
  const [{ data: quiz }, { isAdmin, teacher }] = await Promise.all([
    supabaseAdmin.from("quizzes")
      .select("id, subject_id, teacher_id, title, course_code, admin_code, is_active, opens_at, closes_at, questions, settings, created_at")
      .eq("id", payload.quizId)
      .single(),
    authorizeTeacherOrAdmin(payload.accessToken),
  ]);
  if (!quiz) return { ok: false, error: "Quiz not found." };
  const isOwningTeacher = Boolean(teacher && quiz.teacher_id === teacher.id);
  const isPasscodeMatch = matchesMonitorCode(payload.monitorPasscode, quiz.admin_code);

  const safeQuiz: QuizRecord = {
    id: quiz.id,
    subject_id: quiz.subject_id || null,
    teacher_id: quiz.teacher_id || null,
    title: quiz.title,
    course_code: quiz.course_code || "",
    admin_code: "",
    is_active: Boolean(quiz.is_active),
    opens_at: quiz.opens_at || null,
    closes_at: quiz.closes_at || null,
    questions: [],
    settings: quiz.settings as QuizSettings,
    created_at: quiz.created_at,
  };

  if (!isAdmin && !isOwningTeacher && !isPasscodeMatch) {
    return { ok: true, locked: true, quiz: safeQuiz };
  }

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  if (!(await finalizeExpiredAttempts(new Map([[payload.quizId, bank]])))) {
    return { ok: false, error: "Unable to finalize expired attempts. The monitor will retry." };
  }
  const attemptsData = await listQuizAttempts([payload.quizId], payload.includeAnswers === true);
  if (!attemptsData) return { ok: false, error: "Unable to refresh the monitor. Please try again." };

  const attempts: AttemptRecord[] = attemptsData.map((att) =>
    publicAttempt(att, payload.includeAnswers && att.status === "completed" ? reconstructAttemptAnswers(att, bank) : [])
  );

  return {
    ok: true,
    locked: false,
    canManage: isAdmin || isOwningTeacher,
    quiz: safeQuiz,
    attempts,
  };
}

export async function monitorAttemptControlAction(payload: {
  quizId: string;
  attemptId: string;
  actionType: "force_submit" | "reset_attempt";
  accessToken?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("teacher_id, questions")
    .eq("id", payload.quizId)
    .single();

  if (!quiz) return { ok: false, error: "Quiz not found." };

  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(payload.accessToken);
  const isOwningTeacher = Boolean(teacher && quiz.teacher_id === teacher.id);
  if (!isAdmin && !isOwningTeacher) {
    return { ok: false, error: "Only the owning instructor or a super admin can change attempts." };
  }

  if (payload.actionType === "reset_attempt") {
    const { error } = await supabaseAdmin
      .from("attempts")
      .delete()
      .eq("id", payload.attemptId)
      .eq("quiz_id", payload.quizId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  if (payload.actionType !== "force_submit") return { ok: false, error: "Invalid attempt action." };

  // Force-submit in_progress attempt using saved compact responses
  const { data: att } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("id", payload.attemptId)
    .eq("quiz_id", payload.quizId)
    .single();

  if (!att) return { ok: false, error: "Attempt not found." };

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  if (!(await finalizeAttempt(att as AttemptRecord, bank))) {
    return { ok: false, error: "Unable to finalize this attempt. Please try again." };
  }
  return { ok: true };
}
