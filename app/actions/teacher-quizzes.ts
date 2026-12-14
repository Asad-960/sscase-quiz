"use server";

import type { QuestionItem, QuizRecord, QuizSettings } from "@/lib/types";
import { buildGrandQuizBank, parseGrandQuizSources } from "@/lib/grand-quiz";
import type { GrandQuizSource } from "@/lib/grand-quiz";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { quizValidationError } from "@/lib/quiz-validation";
import { authorizeTeacherOrAdmin } from "@/lib/server/auth";
import { monitorCodeForSave } from "@/lib/server/monitor-code";

type SubjectQuizInput = {
  subject_id: string;
  title: string;
  admin_code: string;
  questions: QuestionItem[];
  settings: QuizSettings;
  opens_at?: string | null;
  closes_at?: string | null;
};

async function findQuizSubject(subjectId: string, { isAdmin, teacher }: Awaited<ReturnType<typeof authorizeTeacherOrAdmin>>) {
  const { data: subject } = await supabaseAdmin.from("subjects")
    .select("teacher_id, course_code")
    .eq("id", subjectId)
    .single();

  return subject && (isAdmin || subject.teacher_id === teacher?.id) ? subject : null;
}

async function insertSubjectQuiz(
  payload: SubjectQuizInput,
  subj: { teacher_id: string | null; course_code: string | null },
): Promise<{ ok: boolean; error?: string; quizId?: string }> {
  const { data, error } = await supabaseAdmin
    .from("quizzes")
    .insert({
      subject_id: payload.subject_id,
      teacher_id: subj.teacher_id,
      course_code: subj.course_code || "",
      title: payload.title.trim(),
      admin_code: monitorCodeForSave(payload.admin_code),
      is_active: true,
      opens_at: payload.opens_at || null,
      closes_at: payload.closes_at || null,
      questions: payload.questions,
      settings: payload.settings,
    })
    .select("id")
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || "Failed to publish quiz." };
  }

  return { ok: true, quizId: data.id };
}

export async function createSubjectQuizAction(accessToken: string, payload: SubjectQuizInput) {
  const auth = await authorizeTeacherOrAdmin(accessToken);
  if (!auth.isAdmin && !auth.teacher) return { ok: false, error: "Unauthorized." };
  const validationError = quizValidationError(payload);
  if (validationError) return { ok: false, error: validationError };

  const subject = await findQuizSubject(payload.subject_id, auth);
  if (!subject) return { ok: false, error: "Subject not found or access denied." };

  return insertSubjectQuiz({ ...payload, settings: { ...payload.settings, isGrandQuiz: undefined } }, subject);
}

export async function createGrandQuizAction(
  accessToken: string,
  payload: {
    subjectId: string;
    title: string;
    sources: GrandQuizSource[];
    timerMinutes: number;
    shuffleQuestions: boolean;
    opensAt?: string | null;
    closesAt?: string | null;
  },
): Promise<{ ok: boolean; error?: string; quizId?: string }> {
  const auth = await authorizeTeacherOrAdmin(accessToken);
  if (!auth.isAdmin && !auth.teacher) return { ok: false, error: "Unauthorized." };

  const sources = parseGrandQuizSources(payload?.sources);
  if (!sources) return { ok: false, error: "Choose a whole number of questions from one or more different quizzes." };
  const subject = await findQuizSubject(payload.subjectId, auth);
  if (!subject) return { ok: false, error: "Subject not found or access denied." };

  const { data: banks, error } = await supabaseAdmin.from("quizzes")
    .select("id, title, questions")
    .eq("subject_id", payload.subjectId)
    .in("id", sources.map((source) => source.quizId));
  if (error || !banks) return { ok: false, error: "Could not load the source quizzes. Please try again." };

  const bank = buildGrandQuizBank(sources, banks);
  if (!bank.ok) return bank;

  const quiz: SubjectQuizInput = {
    subject_id: payload.subjectId,
    title: payload.title,
    admin_code: "",
    questions: bank.questions,
    opens_at: payload.opensAt,
    closes_at: payload.closesAt,
    settings: {
      isGrandQuiz: true,
      questionCount: bank.questions.length,
      shuffleQuestions: payload.shuffleQuestions === true,
      shuffleOptions: false,
      oneAtATime: true,
      timerMinutes: payload.timerMinutes,
      showReviewAfterSubmit: true,
      trackTabSwitches: true,
      allowRetakes: false,
      allowResume: true,
    },
  };
  const validationError = quizValidationError(quiz);
  if (validationError) return { ok: false, error: validationError };

  return insertSubjectQuiz(quiz, subject);
}

export async function getQuizForEditAction(
  accessToken: string,
  quizId: string
): Promise<{ ok: boolean; error?: string; quiz?: QuizRecord }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: quiz, error } = await supabaseAdmin
    .from("quizzes")
    .select("*")
    .eq("id", quizId)
    .single();

  if (error || !quiz) return { ok: false, error: "Quiz not found." };
  if (!isAdmin && quiz.teacher_id !== teacher?.id) {
    return { ok: false, error: "Access denied." };
  }

  return { ok: true, quiz: quiz as QuizRecord };
}

export async function updateQuizFullAction(
  accessToken: string,
  quizId: string,
  payload: {
    title: string;
    admin_code: string;
    is_active: boolean;
    opens_at: string | null;
    closes_at: string | null;
    questions: QuestionItem[];
    settings: QuizSettings;
  }
): Promise<{ ok: boolean; error?: string; adminCode?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: existing } = await supabaseAdmin
    .from("quizzes")
    .select("teacher_id, settings")
    .eq("id", quizId)
    .single();

  if (!existing || (!isAdmin && existing.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const isGrandQuiz = existing.settings?.isGrandQuiz === true;
  const settings: QuizSettings = {
    ...payload.settings,
    isGrandQuiz: isGrandQuiz || undefined,
    ...(isGrandQuiz ? { questionCount: existing.settings.questionCount } : {}),
  };
  const validationError = quizValidationError({ ...payload, settings });
  if (validationError) return { ok: false, error: validationError };
  const adminCode = monitorCodeForSave(payload.admin_code);

  const { error } = await supabaseAdmin
    .from("quizzes")
    .update({
      title: payload.title.trim(),
      admin_code: adminCode,
      is_active: payload.is_active,
      opens_at: payload.opens_at || null,
      closes_at: payload.closes_at || null,
      ...(isGrandQuiz ? {} : { questions: payload.questions }),
      settings,
    })
    .eq("id", quizId);

  if (error) return { ok: false, error: error.message };
  return { ok: true, adminCode };
}

export async function toggleQuizSettingAction(
  accessToken: string,
  quizId: string,
  patch: {
    is_active?: boolean;
    allowRetakes?: boolean;
    allowExplanation?: boolean;
    allowResume?: boolean;
  }
): Promise<{ ok: boolean; error?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: existing } = await supabaseAdmin
    .from("quizzes")
    .select("teacher_id, is_active, settings")
    .eq("id", quizId)
    .single();

  if (!existing || (!isAdmin && existing.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const nextSettings: QuizSettings = {
    ...(existing.settings as QuizSettings),
  };
  if (patch.allowRetakes !== undefined) nextSettings.allowRetakes = patch.allowRetakes;
  if (patch.allowExplanation !== undefined) nextSettings.allowExplanation = patch.allowExplanation;
  if (patch.allowResume !== undefined) nextSettings.allowResume = patch.allowResume;

  const updateBody: Record<string, unknown> = { settings: nextSettings };
  if (patch.is_active !== undefined) updateBody.is_active = patch.is_active;

  const { error } = await supabaseAdmin.from("quizzes").update(updateBody).eq("id", quizId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function deleteTeacherQuizAction(
  accessToken: string,
  quizId: string
): Promise<{ ok: boolean; error?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: existing } = await supabaseAdmin
    .from("quizzes")
    .select("teacher_id")
    .eq("id", quizId)
    .single();

  if (!existing || (!isAdmin && existing.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const { error } = await supabaseAdmin.from("quizzes").delete().eq("id", quizId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
