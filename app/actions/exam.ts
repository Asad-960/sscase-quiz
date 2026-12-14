"use server";

import type {
  AttemptRecord,
  GradedAnswer,
  QuestionItem,
  QuizRecord,
  QuizSettings,
  SanitizedQuestion,
  UserProfile,
} from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  buildCompactAttemptPlan,
  getAttemptDeadline,
  isAttemptExpired,
  isQuizAvailableNow,
  mapCompactResponsesToDisplayAnswers,
  mapDisplayAnswersToCompactResponses,
  materializeSanitizedQuestions,
  reconstructAttemptAnswers,
  remainingAttemptSeconds,
} from "@/lib/quiz-engine";
import { resolveStudent } from "@/lib/server/auth";
import { cleanCounter, finalizeAttempt } from "@/lib/server/attempts";

export async function getStudentExamOverviewAction(
  accessToken: string,
  quizId: string
): Promise<{
  ok: boolean;
  error?: string;
  profile?: UserProfile;
  quiz?: QuizRecord;
  resumableAttempt?: {
    id: string;
    currentQ: number;
    totalQ: number;
    secondsLeft: number | null;
    canResume: boolean;
  } | null;
  latestCompleted?: {
    score: number;
    totalQ: number;
    tabSwitches: number;
    gradedList: GradedAnswer[];
  } | null;
}> {
  const student = await resolveStudent(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("*")
    .eq("id", quizId)
    .single();

  if (!quiz) return { ok: false, error: "Assessment not found." };

  // Verify enrollment if quiz belongs to a Subject
  if (quiz.subject_id) {
    const { data: enrollment } = await supabaseAdmin
      .from("subject_enrollments")
      .select("id")
      .eq("subject_id", quiz.subject_id)
      .eq("student_id", student.id)
      .single();

    if (!enrollment) {
      return { ok: false, error: "You are not enrolled in this course." };
    }
  }

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  const settings = quiz.settings as QuizSettings;

  // Check for active in_progress attempt
  const { data: inProgressList, error: progressError } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "in_progress")
    .order("started_at", { ascending: false })
    .limit(1);
  if (progressError) return { ok: false, error: "Unable to load exam progress. Please try again." };

  let resumableAttempt: {
    id: string;
    currentQ: number;
    totalQ: number;
    secondsLeft: number | null;
    canResume: boolean;
  } | null = null;

  if (inProgressList && inProgressList.length > 0) {
    const activeAtt = inProgressList[0] as AttemptRecord;
    const now = Date.now();
    const expired = isAttemptExpired(activeAtt.expires_at, now);

    if (expired) {
      if (!(await finalizeAttempt(activeAtt, bank))) {
        return { ok: false, error: "Unable to finalize your earlier attempt. Please try again." };
      }
    } else {
      resumableAttempt = {
        id: activeAtt.id,
        currentQ: activeAtt.current_q || 1,
        totalQ: activeAtt.total_q || 1,
        secondsLeft: remainingAttemptSeconds(activeAtt.expires_at, now),
        canResume: settings.allowResume !== false && Boolean(activeAtt.order_map?.length),
      };
    }
  }

  const { data: completedList, error: completedError } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "completed")
    .order("submitted_at", { ascending: false })
    .limit(1);
  if (completedError) return { ok: false, error: "Unable to load exam results. Please try again." };

  let latestCompleted: {
    score: number;
    totalQ: number;
    tabSwitches: number;
    gradedList: GradedAnswer[];
  } | null = null;

  if (completedList && completedList.length > 0) {
    const latest = completedList[0] as AttemptRecord;
    latestCompleted = {
      score: latest.score,
      totalQ: latest.total_q,
      tabSwitches: latest.tab_switches,
      gradedList: settings.showReviewAfterSubmit ? reconstructAttemptAnswers(latest, bank) : [],
    };
  }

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
    settings,
    created_at: quiz.created_at,
  };

  return {
    ok: true,
    profile: student,
    quiz: safeQuiz,
    resumableAttempt,
    latestCompleted,
  };
}

export async function startOrResumeAttemptAction(
  accessToken: string,
  quizId: string
): Promise<{
  ok: boolean;
  error?: string;
  mode?: "started" | "resumed";
  attemptId?: string;
  questions?: SanitizedQuestion[];
  currentIndex?: number;
  restoredAnswers?: Record<number, string>;
  secondsLeft?: number | null;
  tabSwitches?: number;
}> {
  const student = await resolveStudent(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("*")
    .eq("id", quizId)
    .single();

  if (!quiz) return { ok: false, error: "Assessment not found." };

  if (quiz.subject_id) {
    const { data: enrollment } = await supabaseAdmin
      .from("subject_enrollments")
      .select("id")
      .eq("subject_id", quiz.subject_id)
      .eq("student_id", student.id)
      .single();

    if (!enrollment) {
      return { ok: false, error: "You are not enrolled in this subject." };
    }
  }

  const avail = isQuizAvailableNow(quiz as QuizRecord);
  if (!avail.available) {
    return { ok: false, error: avail.reason };
  }

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  const settings = quiz.settings as QuizSettings;
  const allowExplanation = Boolean(settings.allowExplanation);

  // 1. Check for resumable in_progress attempt
  const { data: inProgressList, error: progressError } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "in_progress")
    .order("started_at", { ascending: false })
    .limit(1);
  if (progressError) return { ok: false, error: "Unable to load exam progress. Please try again." };

  if (inProgressList && inProgressList.length > 0) {
    const activeAtt = inProgressList[0] as AttemptRecord;
    const now = Date.now();
    const expired = isAttemptExpired(activeAtt.expires_at, now);

    if (!expired && settings.allowResume !== false && Array.isArray(activeAtt.order_map) && activeAtt.order_map.length > 0) {
      const sanitized = materializeSanitizedQuestions(
        activeAtt.question_snapshot ?? bank,
        activeAtt.order_map,
        Array.isArray(activeAtt.opt_orders) ? activeAtt.opt_orders : [],
        allowExplanation
      );
      const restoredAnswers = mapCompactResponsesToDisplayAnswers(
        activeAtt.question_snapshot ?? bank,
        activeAtt.order_map,
        Array.isArray(activeAtt.opt_orders) ? activeAtt.opt_orders : [],
        Array.isArray(activeAtt.responses) ? activeAtt.responses : []
      );
      const clampedIdx = Math.min(
        Math.max(0, (activeAtt.current_q || 1) - 1),
        Math.max(0, sanitized.length - 1)
      );

      return {
        ok: true,
        mode: "resumed",
        attemptId: activeAtt.id,
        questions: sanitized,
        currentIndex: clampedIdx,
        restoredAnswers,
        secondsLeft: remainingAttemptSeconds(activeAtt.expires_at, now),
        tabSwitches: activeAtt.tab_switches || 0,
      };
    }

    // Otherwise finalize old in_progress attempt before starting fresh
    if (!expired && activeAtt.order_map?.length) {
      return { ok: false, error: "An attempt is already running. Continuing it from another page is disabled." };
    }
    if (!(await finalizeAttempt(activeAtt, bank))) {
      return { ok: false, error: "Unable to finalize your earlier attempt. Please try again." };
    }
  }

  // 2. Enforce retake policy if student already completed an attempt
  const { data: priorCompleted, error: priorError } = await supabaseAdmin
    .from("attempts")
    .select("id")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "completed")
    .limit(1);
  if (priorError) return { ok: false, error: "Unable to verify earlier attempts. Please try again." };

  if (priorCompleted && priorCompleted.length > 0 && !settings.allowRetakes) {
    return { ok: false, error: "Retakes are disabled for this assessment." };
  }

  const plan = buildCompactAttemptPlan(bank, settings);
  if (!plan.orderMap.length) return { ok: false, error: "This assessment has no questions." };
  const questionSnapshot = plan.orderMap.map((index) => bank[index]);
  const orderMap = questionSnapshot.map((_, index) => index);
  const sanitized = materializeSanitizedQuestions(questionSnapshot, orderMap, plan.optOrders, allowExplanation);
  const startedAt = Date.now();
  const expiresAt = getAttemptDeadline(startedAt, Number(settings.timerMinutes || 0), quiz.closes_at);

  const { data: inserted, error: insertErr } = await supabaseAdmin
    .from("attempts")
    .insert({
      quiz_id: quizId,
      user_id: student.id,
      student_name: student.full_name,
      roll_no: student.roll_no || "N/A",
      university: student.university || "CASE Islamabad",
      status: "in_progress",
      current_q: 1,
      total_q: orderMap.length,
      tab_switches: 0,
      order_map: orderMap,
      opt_orders: plan.optOrders,
      responses: plan.responses,
      question_snapshot: questionSnapshot,
      started_at: new Date(startedAt).toISOString(),
      expires_at: expiresAt,
      answers: [],
    })
    .select("id")
    .single();

  if (insertErr || !inserted) {
    if (insertErr?.code === "23505") {
      return { ok: false, error: "An attempt already exists. Refresh to see its current status." };
    }
    return { ok: false, error: "Failed to start exam session. Please try again." };
  }

  return {
    ok: true,
    mode: "started",
    attemptId: inserted.id,
    questions: sanitized,
    currentIndex: 0,
    restoredAnswers: {},
    secondsLeft: remainingAttemptSeconds(expiresAt, Date.now()),
    tabSwitches: 0,
  };
}

export async function autosaveAttemptProgressAction(
  accessToken: string,
  payload: {
    attemptId: string;
    currentQ: number;
    displayAnswers: Record<number, string>;
    tabSwitches: number;
  }
): Promise<{ ok: boolean; closed?: boolean }> {
  const receivedAt = Date.now();
  const student = await resolveStudent(accessToken);
  if (!student) return { ok: false };

  const { data: attempt } = await supabaseAdmin
    .from("attempts")
    .select("id, user_id, status, expires_at, quiz_id, question_snapshot, order_map, opt_orders, tab_switches, total_q, revision")
    .eq("id", payload.attemptId)
    .single();

  if (!attempt || attempt.user_id !== student.id) {
    return { ok: false };
  }

  if (attempt.status !== "in_progress" || isAttemptExpired(attempt.expires_at, receivedAt)) {
    return { ok: false, closed: true };
  }

  const { data: quiz } = attempt.question_snapshot ? { data: null } : await supabaseAdmin
    .from("quizzes").select("questions").eq("id", attempt.quiz_id).single();
  if (!attempt.question_snapshot && !quiz) return { ok: false };

  const bank: QuestionItem[] = attempt.question_snapshot ?? quiz?.questions ?? [];
  const compactResponses = mapDisplayAnswersToCompactResponses(
    bank,
    Array.isArray(attempt.order_map) ? attempt.order_map : [],
    Array.isArray(attempt.opt_orders) ? attempt.opt_orders : [],
    payload.displayAnswers ?? {}
  );

  const safeTabSwitches = Math.max(
    Number(attempt.tab_switches || 0),
    cleanCounter(payload.tabSwitches, 1_000_000)
  );

  const { data, error } = await supabaseAdmin
    .from("attempts")
    .update({
      current_q: Math.max(1, cleanCounter(payload.currentQ, attempt.total_q)),
      responses: compactResponses,
      tab_switches: safeTabSwitches,
      revision: (attempt.revision ?? 0) + 1,
    })
    .eq("id", attempt.id)
    .eq("status", "in_progress")
    .eq("revision", attempt.revision ?? 0)
    .select("id")
    .maybeSingle();

  return { ok: !error && Boolean(data) };
}

export async function getQuestionExplanationAction(
  accessToken: string,
  payload: {
    attemptId: string;
    qIndex: number;
  }
): Promise<{ ok: boolean; error?: string; explanation?: string }> {
  const student = await resolveStudent(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: attempt } = await supabaseAdmin
    .from("attempts")
    .select("quiz_id, user_id, status, expires_at, order_map, question_snapshot")
    .eq("id", payload.attemptId)
    .single();

  if (!attempt || attempt.user_id !== student.id || attempt.status !== "in_progress" ||
      isAttemptExpired(attempt.expires_at, Date.now()) || !attempt.order_map?.includes(payload.qIndex)) {
    return { ok: false, error: "Unauthorized request." };
  }

  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("questions, settings")
    .eq("id", attempt.quiz_id)
    .single();

  if (!quiz || !quiz.settings?.allowExplanation) {
    return { ok: false, error: "Explanations are disabled for this assessment." };
  }

  const bank: QuestionItem[] = attempt.question_snapshot ?? quiz.questions ?? [];
  const item = bank[payload.qIndex];
  if (!item) return { ok: false, error: "Question not found." };

  return {
    ok: true,
    explanation: item.explanation?.trim() || "No explanation note was provided for this question.",
  };
}

export async function submitStudentAttemptAction(
  accessToken: string,
  payload: {
    attemptId: string;
    displayAnswers: Record<number, string>;
    tabSwitches: number;
    useSavedResponses?: boolean;
  }
): Promise<{
  ok: boolean;
  error?: string;
  score?: number;
  totalQ?: number;
  gradedList?: GradedAnswer[];
}> {
  const receivedAt = Date.now();
  const student = await resolveStudent(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: attempt } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("id", payload.attemptId)
    .single();

  if (!attempt || attempt.user_id !== student.id) {
    return { ok: false, error: "Attempt not found." };
  }

  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("questions, settings")
    .eq("id", attempt.quiz_id)
    .single();

  if (!quiz) return { ok: false, error: "Assessment unavailable. Please try again." };
  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  const completed = await finalizeAttempt(attempt as AttemptRecord, bank, payload.useSavedResponses ? undefined : {
    receivedAt,
    displayAnswers: payload.displayAnswers ?? {},
    tabSwitches: payload.tabSwitches,
  });
  if (!completed) return { ok: false, error: "Unable to confirm submission. Please try again." };

  return {
    ok: true,
    score: completed.score,
    totalQ: completed.total_q,
    gradedList: quiz.settings?.showReviewAfterSubmit ? reconstructAttemptAnswers(completed, bank) : [],
  };
}
