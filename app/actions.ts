"use server";

import { cookies, headers } from "next/headers";
import crypto from "crypto";
import { QuestionItem, QuizSettings, GradedAnswer } from "@/lib/supabase";
import { supabaseAdmin } from "@/lib/supabase-admin";

const ADMIN_COOKIE_NAME = "uniassess_admin_session";
const RATE_LIMIT_COOKIE_NAME = "uniassess_admin_rl";

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

type RateLimitEntry = {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
};

const ipRateLimits = new Map<string, RateLimitEntry>();

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value).digest();
}

function timingSafeMatch(input: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256(input), sha256(expected));
}

function getExpectedSessionToken(): string | null {
  const passcode = process.env.ADMIN_CREATOR_PASSCODE?.trim();
  if (!passcode) return null;
  return crypto.createHash("sha256").update(`uniassess:${passcode}`).digest("hex");
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function loginAsAdmin(passcode: string): Promise<{ ok: boolean; error?: string }> {
  const expectedPasscode = process.env.ADMIN_CREATOR_PASSCODE?.trim();
  const expectedToken = getExpectedSessionToken();

  if (!expectedPasscode || !expectedToken) {
    return {
      ok: false,
      error: "ADMIN_CREATOR_PASSCODE is not configured on the server.",
    };
  }

  const now = Date.now();
  const headerStore = await headers();
  const cookieStore = await cookies();

  const forwardedFor = headerStore.get("x-forwarded-for") || "";
  const clientIp = forwardedFor.split(",")[0]?.trim() || headerStore.get("x-real-ip") || "unknown";

  const ipRecord = ipRateLimits.get(clientIp);
  if (ipRecord && ipRecord.lockedUntil > now) {
    const minsLeft = Math.ceil((ipRecord.lockedUntil - now) / 60000);
    return {
      ok: false,
      error: `Too many failed attempts. Admin login is locked for ${minsLeft} minute${minsLeft > 1 ? "s" : ""}.`,
    };
  }

  const rlCookieRaw = cookieStore.get(RATE_LIMIT_COOKIE_NAME)?.value;
  let cookieCount = 0;
  if (rlCookieRaw) {
    const [countStr, lockedUntilStr] = rlCookieRaw.split(":");
    const lockedUntil = Number(lockedUntilStr || 0);
    if (lockedUntil > now) {
      const minsLeft = Math.ceil((lockedUntil - now) / 60000);
      return {
        ok: false,
        error: `Too many failed attempts. Admin login is locked for ${minsLeft} minute${minsLeft > 1 ? "s" : ""}.`,
      };
    }
    cookieCount = Number(countStr || 0);
  }

  const trimmed = passcode.trim();
  const isValid = trimmed.length > 0 && timingSafeMatch(trimmed, expectedPasscode);

  if (!isValid) {
    await new Promise((resolve) => setTimeout(resolve, 600));

    const baseCount =
      ipRecord && now - ipRecord.firstAttemptAt < LOCKOUT_WINDOW_MS ? ipRecord.count : 0;
    const nextCount = Math.max(baseCount, cookieCount) + 1;
    const lockedUntil = nextCount >= MAX_LOGIN_ATTEMPTS ? now + LOCKOUT_WINDOW_MS : 0;

    ipRateLimits.set(clientIp, {
      count: nextCount,
      firstAttemptAt: ipRecord?.firstAttemptAt || now,
      lockedUntil,
    });

    cookieStore.set(RATE_LIMIT_COOKIE_NAME, `${nextCount}:${lockedUntil}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.ceil(LOCKOUT_WINDOW_MS / 1000),
    });

    if (lockedUntil > now) {
      return {
        ok: false,
        error: "Too many failed attempts (5/5). Admin login locked for 15 minutes.",
      };
    }

    const remaining = MAX_LOGIN_ATTEMPTS - nextCount;
    return {
      ok: false,
      error: `Invalid Admin / Faculty Passcode. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before 15-minute lockout.`,
    };
  }

  ipRateLimits.delete(clientIp);
  cookieStore.delete(RATE_LIMIT_COOKIE_NAME);

  cookieStore.set(ADMIN_COOKIE_NAME, expectedToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  return { ok: true };
}

export async function checkAdminSession(): Promise<boolean> {
  const expectedToken = getExpectedSessionToken();
  if (!expectedToken) return false;

  const cookieStore = await cookies();
  const current = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!current || current.length !== expectedToken.length) return false;

  return crypto.timingSafeEqual(Buffer.from(current), Buffer.from(expectedToken));
}

export async function logoutAdmin(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_COOKIE_NAME);
}

export async function createQuizAction(payload: {
  title: string;
  course_code: string;
  admin_code: string;
  questions: QuestionItem[];
  settings: QuizSettings;
}): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) {
    return { ok: false, error: "Unauthorized. Please sign in as Admin / Faculty." };
  }

  const { error } = await supabaseAdmin.from("quizzes").insert({
    title: payload.title,
    course_code: payload.course_code,
    admin_code: payload.admin_code,
    is_active: true,
    questions: payload.questions,
    settings: payload.settings,
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function toggleQuizActiveAction(
  quizId: string,
  isActive: boolean
): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const { error } = await supabaseAdmin
    .from("quizzes")
    .update({ is_active: isActive })
    .eq("id", quizId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function toggleQuizRetakesAction(
  quizId: string,
  currentSettings: QuizSettings,
  allowRetakes: boolean
): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const updatedSettings: QuizSettings = {
    ...currentSettings,
    allowRetakes,
  };

  const { error } = await supabaseAdmin
    .from("quizzes")
    .update({ settings: updatedSettings })
    .eq("id", quizId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function toggleQuizExplanationAction(
  quizId: string,
  currentSettings: QuizSettings,
  allowExplanation: boolean
): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const updatedSettings: QuizSettings = {
    ...currentSettings,
    allowExplanation,
  };

  const { error } = await supabaseAdmin
    .from("quizzes")
    .update({ settings: updatedSettings })
    .eq("id", quizId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function deleteQuizAction(quizId: string): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const { error } = await supabaseAdmin.from("quizzes").delete().eq("id", quizId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export type SanitizedQuestion = {
  qIndex: number;
  question: string;
  options: string[];
  hasExplanation: boolean;
};

export async function startStudentAttemptAction(payload: {
  quizId: string;
  userId: string;
  studentName: string;
  rollNo: string;
  university: string;
}): Promise<{
  ok: boolean;
  error?: string;
  attemptId?: string;
  questions?: SanitizedQuestion[];
}> {
  const { data: quiz, error: quizErr } = await supabaseAdmin
    .from("quizzes")
    .select("*")
    .eq("id", payload.quizId)
    .single();

  if (quizErr || !quiz) {
    return { ok: false, error: "Assessment not found." };
  }

  if (!quiz.is_active) {
    return { ok: false, error: "This assessment is currently closed by the instructor." };
  }

  const { data: priorCompleted } = await supabaseAdmin
    .from("attempts")
    .select("id")
    .eq("quiz_id", payload.quizId)
    .eq("user_id", payload.userId)
    .eq("status", "completed")
    .limit(1);

  if (priorCompleted && priorCompleted.length > 0 && !quiz.settings?.allowRetakes) {
    return { ok: false, error: "Retakes are disabled for this assessment." };
  }

  const allowExplanation = Boolean(quiz.settings?.allowExplanation);
  const allQuestions: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  let indexedPool: SanitizedQuestion[] = allQuestions.map((q, idx) => ({
    qIndex: idx,
    question: q.question,
    options: [...q.options],
    hasExplanation: allowExplanation && Boolean(q.explanation && q.explanation.trim().length > 0),
  }));

  if (quiz.settings?.shuffleQuestions) {
    indexedPool = shuffleArray(indexedPool);
  }

  const limit = Math.min(Math.max(1, Number(quiz.settings?.questionCount || 10)), indexedPool.length);
  indexedPool = indexedPool.slice(0, limit);

  if (quiz.settings?.shuffleOptions) {
    indexedPool = indexedPool.map((item) => ({
      ...item,
      options: shuffleArray(item.options),
    }));
  }

  const { data: attemptRow, error: insertErr } = await supabaseAdmin
    .from("attempts")
    .insert({
      quiz_id: payload.quizId,
      user_id: payload.userId,
      student_name: payload.studentName,
      roll_no: payload.rollNo || "N/A",
      university: payload.university || "N/A",
      status: "in_progress",
      current_q: 1,
      total_q: indexedPool.length,
      tab_switches: 0,
    })
    .select("id")
    .single();

  if (insertErr || !attemptRow) {
    return { ok: false, error: insertErr?.message || "Failed to initialize exam session." };
  }

  return {
    ok: true,
    attemptId: attemptRow.id,
    questions: indexedPool,
  };
}

export async function getQuestionExplanationAction(payload: {
  attemptId: string;
  userId: string;
  qIndex: number;
}): Promise<{ ok: boolean; error?: string; explanation?: string }> {
  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("attempts")
    .select("quiz_id, user_id")
    .eq("id", payload.attemptId)
    .single();

  if (attErr || !attempt || attempt.user_id !== payload.userId) {
    return { ok: false, error: "Unauthorized request." };
  }

  const { data: quiz, error: quizErr } = await supabaseAdmin
    .from("quizzes")
    .select("questions, settings")
    .eq("id", attempt.quiz_id)
    .single();

  if (quizErr || !quiz) {
    return { ok: false, error: "Assessment not found." };
  }

  if (!quiz.settings?.allowExplanation) {
    return { ok: false, error: "Explanations are disabled for this assessment." };
  }

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  const item = bank[payload.qIndex];
  if (!item) {
    return { ok: false, error: "Question not found." };
  }

  return {
    ok: true,
    explanation: item.explanation?.trim() || "No explanation note was provided for this question.",
  };
}

export async function submitStudentAttemptAction(payload: {
  attemptId: string;
  userId: string;
  tabSwitches: number;
  responses: { qIndex: number; chosen: string }[];
}): Promise<{
  ok: boolean;
  error?: string;
  score?: number;
  totalQ?: number;
  gradedList?: GradedAnswer[];
}> {
  const { data: attempt, error: attErr } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("id", payload.attemptId)
    .single();

  if (attErr || !attempt) {
    return { ok: false, error: "Attempt record not found." };
  }

  if (attempt.user_id !== payload.userId) {
    return { ok: false, error: "Unauthorized submission." };
  }

  if (attempt.status === "completed") {
    return {
      ok: true,
      score: attempt.score,
      totalQ: attempt.total_q,
      gradedList: Array.isArray(attempt.answers) ? attempt.answers : [],
    };
  }

  const { data: quiz, error: quizErr } = await supabaseAdmin
    .from("quizzes")
    .select("questions")
    .eq("id", attempt.quiz_id)
    .single();

  if (quizErr || !quiz || !Array.isArray(quiz.questions)) {
    return { ok: false, error: "Question bank unavailable for grading." };
  }

  const bank: QuestionItem[] = quiz.questions;
  const seenIndices = new Set<number>();
  let score = 0;
  const gradedList: GradedAnswer[] = [];

  for (const resp of payload.responses) {
    if (
      typeof resp.qIndex !== "number" ||
      resp.qIndex < 0 ||
      resp.qIndex >= bank.length ||
      seenIndices.has(resp.qIndex)
    ) {
      continue;
    }
    seenIndices.add(resp.qIndex);

    const realQ = bank[resp.qIndex];
    const chosen = String(resp.chosen || "").trim();
    const isCorrect = chosen !== "" && chosen === realQ.correctAnswer.trim();
    if (isCorrect) score++;

    gradedList.push({
      question: realQ.question,
      chosen,
      correct: realQ.correctAnswer,
      isCorrect,
      explanation: realQ.explanation,
    });
  }

  const finalTabSwitches = Math.max(Number(attempt.tab_switches || 0), Number(payload.tabSwitches || 0));

  const { error: updateErr } = await supabaseAdmin
    .from("attempts")
    .update({
      status: "completed",
      current_q: gradedList.length || attempt.total_q,
      score,
      tab_switches: finalTabSwitches,
      answers: gradedList,
      submitted_at: new Date().toISOString(),
    })
    .eq("id", payload.attemptId);

  if (updateErr) {
    return { ok: false, error: updateErr.message };
  }

  return {
    ok: true,
    score,
    totalQ: gradedList.length || attempt.total_q,
    gradedList,
  };
}