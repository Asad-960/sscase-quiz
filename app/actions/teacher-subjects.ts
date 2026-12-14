"use server";

import crypto from "crypto";
import type {
  QuestionItem,
  QuizRecord,
  QuizSettings,
  SubjectEnrollmentRecord,
  SubjectRecord,
  UserProfile,
} from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { resolveUserFromToken, authorizeTeacherOrAdmin } from "@/lib/server/auth";
import { finalizeExpiredAttempts, listQuizAttempts } from "@/lib/server/attempts";
import { LEGACY_MONITOR_CODE } from "@/lib/server/monitor-code";

export async function getTeacherWorkspaceAction(accessToken: string): Promise<{
  ok: boolean;
  error?: string;
  teacher?: UserProfile;
  subjects?: SubjectRecord[];
}> {
  const teacher = await resolveUserFromToken(accessToken);
  if (!teacher || teacher.role !== "teacher") {
    return { ok: false, error: "Unauthorized faculty session." };
  }

  const [{ data: subjectsData }, { data: enrollData }, { data: quizData }] = await Promise.all([
    supabaseAdmin
      .from("subjects")
      .select("*")
      .eq("teacher_id", teacher.id)
      .order("created_at", { ascending: false }),
    supabaseAdmin.from("subject_enrollments").select("subject_id"),
    supabaseAdmin.from("quizzes").select("subject_id").eq("teacher_id", teacher.id),
  ]);

  const enrollCounts = new Map<string, number>();
  (enrollData || []).forEach((r: { subject_id: string }) => {
    enrollCounts.set(r.subject_id, (enrollCounts.get(r.subject_id) || 0) + 1);
  });

  const quizCounts = new Map<string, number>();
  (quizData || []).forEach((r: { subject_id: string | null }) => {
    if (r.subject_id) {
      quizCounts.set(r.subject_id, (quizCounts.get(r.subject_id) || 0) + 1);
    }
  });

  const subjects: SubjectRecord[] = (subjectsData || []).map((s: Record<string, unknown>) => ({
    id: String(s.id),
    teacher_id: teacher.id,
    course_code: String(s.course_code || ""),
    title: String(s.title),
    section: String(s.section || ""),
    description: String(s.description || ""),
    invite_code: String(s.invite_code),
    is_invite_active: Boolean(s.is_invite_active),
    created_at: String(s.created_at),
    teacher_name: teacher.full_name,
    enrolled_count: enrollCounts.get(String(s.id)) || 0,
    quiz_count: quizCounts.get(String(s.id)) || 0,
  }));

  return { ok: true, teacher, subjects };
}

export async function createSubjectAction(
  accessToken: string,
  payload: {
    course_code: string;
    title: string;
    section?: string;
    description?: string;
  }
): Promise<{ ok: boolean; error?: string; subjectId?: string }> {
  const teacher = await resolveUserFromToken(accessToken);
  if (!teacher || teacher.role !== "teacher") {
    return { ok: false, error: "Unauthorized." };
  }

  if (!payload.title.trim()) {
    return { ok: false, error: "Subject title is required." };
  }

  const inviteCode = crypto.randomBytes(5).toString("hex");

  const { data, error } = await supabaseAdmin
    .from("subjects")
    .insert({
      teacher_id: teacher.id,
      course_code: payload.course_code.trim().toUpperCase(),
      title: payload.title.trim(),
      section: payload.section?.trim() || "",
      description: payload.description?.trim() || "",
      invite_code: inviteCode,
      is_invite_active: true,
    })
    .select("id")
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || "Failed to create subject." };
  }

  return { ok: true, subjectId: data.id };
}

export async function updateSubjectAction(
  accessToken: string,
  subjectId: string,
  payload: {
    course_code: string;
    title: string;
    section?: string;
    description?: string;
    is_invite_active: boolean;
  }
): Promise<{ ok: boolean; error?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("teacher_id")
    .eq("id", subjectId)
    .single();

  if (!subj || (!isAdmin && subj.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const { error } = await supabaseAdmin
    .from("subjects")
    .update({
      course_code: payload.course_code.trim().toUpperCase(),
      title: payload.title.trim(),
      section: payload.section?.trim() || "",
      description: payload.description?.trim() || "",
      is_invite_active: payload.is_invite_active,
    })
    .eq("id", subjectId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function regenerateSubjectInviteAction(
  accessToken: string,
  subjectId: string
): Promise<{ ok: boolean; error?: string; inviteCode?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("teacher_id")
    .eq("id", subjectId)
    .single();

  if (!subj || (!isAdmin && subj.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const newCode = crypto.randomBytes(5).toString("hex");
  const { error } = await supabaseAdmin
    .from("subjects")
    .update({ invite_code: newCode, is_invite_active: true })
    .eq("id", subjectId);

  if (error) return { ok: false, error: error.message };
  return { ok: true, inviteCode: newCode };
}

export async function deleteSubjectAction(
  accessToken: string,
  subjectId: string
): Promise<{ ok: boolean; error?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("teacher_id")
    .eq("id", subjectId)
    .single();

  if (!subj || (!isAdmin && subj.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const { error } = await supabaseAdmin.from("subjects").delete().eq("id", subjectId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function getTeacherSubjectDetailAction(
  accessToken: string,
  subjectId: string
): Promise<{
  ok: boolean;
  error?: string;
  subject?: SubjectRecord;
  quizzes?: QuizRecord[];
  enrollments?: SubjectEnrollmentRecord[];
  gradebookRows?: Record<string, unknown>[];
}> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("*")
    .eq("id", subjectId)
    .single();

  if (!subj || (!isAdmin && subj.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Subject not found or access denied." };
  }

  const [{ data: quizzesData, error: quizError }, { data: enrollData, error: enrollmentError }] = await Promise.all([
    supabaseAdmin
      .from("quizzes")
      .select("id, subject_id, teacher_id, title, course_code, admin_code, is_active, opens_at, closes_at, settings, created_at, questions")
      .eq("subject_id", subjectId)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("subject_enrollments")
      .select("*")
      .eq("subject_id", subjectId)
      .order("enrolled_at", { ascending: false }),
  ]);
  if (quizError || enrollmentError) return { ok: false, error: "Unable to load the subject workspace." };

  const studentIds = (enrollData || []).map((e: { student_id: string }) => e.student_id);
  const quizIds = (quizzesData || []).map((q: { id: string }) => q.id);

  const banks = new Map<string, QuestionItem[]>((quizzesData || []).map((quiz) => [
    quiz.id, Array.isArray(quiz.questions) ? quiz.questions : [],
  ]));
  if (!(await finalizeExpiredAttempts(banks))) return { ok: false, error: "Unable to finalize expired attempts." };

  const [{ data: studentProfiles, error: profilesError }, allAttempts] = await Promise.all([
    studentIds.length > 0
      ? supabaseAdmin.from("profiles").select("*").in("id", studentIds)
      : Promise.resolve({ data: [], error: null }),
    listQuizAttempts(quizIds, false),
  ]);
  if (profilesError || !allAttempts) return { ok: false, error: "Unable to load the roster or gradebook." };

  const profileMap = new Map<string, UserProfile>();
  ((studentProfiles || []) as UserProfile[]).forEach((p) => profileMap.set(p.id, p));

  const attemptCounts = new Map<string, number>();
  allAttempts.forEach((a) => {
    attemptCounts.set(a.quiz_id, (attemptCounts.get(a.quiz_id) || 0) + 1);
  });

  const quizzes: QuizRecord[] = (quizzesData || []).map((q: Record<string, unknown>) => {
    const qArr = Array.isArray(q.questions) ? q.questions : [];
    return {
      id: String(q.id),
      subject_id: subjectId,
      teacher_id: (q.teacher_id as string | null) || null,
      title: String(q.title),
      course_code: String(q.course_code || subj.course_code || ""),
      admin_code: q.admin_code === LEGACY_MONITOR_CODE ? "" : String(q.admin_code || ""),
      is_active: Boolean(q.is_active),
      opens_at: (q.opens_at as string | null) || null,
      closes_at: (q.closes_at as string | null) || null,
      questions: [],
      settings: q.settings as QuizSettings,
      created_at: String(q.created_at),
      attempt_count: attemptCounts.get(String(q.id)) || 0,
      question_pool_size: qArr.length,
    };
  });

  const enrollments: SubjectEnrollmentRecord[] = (enrollData || []).map(
    (e: { id: string; subject_id: string; student_id: string; enrolled_at: string }) => {
      const completedForStudent = allAttempts.filter(
        (a) => a.user_id === e.student_id && a.status === "completed"
      );
      const uniqueCompletedQuizzes = new Set(completedForStudent.map((a) => a.quiz_id)).size;
      return {
        id: e.id,
        subject_id: e.subject_id,
        student_id: e.student_id,
        enrolled_at: e.enrolled_at,
        student: profileMap.get(e.student_id),
        completed_quizzes: uniqueCompletedQuizzes,
      };
    }
  );

  const gradebookHeaders = new Set(["Student Name", "Roll Number", "University", "Email", "Overall Percentage (%)", "__proto__"]);
  const quizColumns = quizzes.map((quiz) => {
    let header = quiz.title;
    for (let index = 2; gradebookHeaders.has(header); index++) header = `${quiz.title} (${index})`;
    gradebookHeaders.add(header);
    return { id: quiz.id, header };
  });

  // Build the gradebook using each student's best completed attempt per quiz.
  const gradebookRows: Record<string, unknown>[] = enrollments.map((enr) => {
    const st = enr.student;
    const row: Record<string, unknown> = {
      "Student Name": st?.full_name || "Student",
      "Roll Number": st?.roll_no || "",
      University: st?.university || "",
      Email: st?.email || "",
    };

    let totalEarned = 0;
    let totalPossible = 0;

    for (const { id, header } of quizColumns) {
      const completed = allAttempts.filter(
        (a) => a.user_id === enr.student_id && a.quiz_id === id && a.status === "completed"
      );
      if (completed.length > 0) {
        const best = completed.reduce((prev, curr) => (curr.score > prev.score ? curr : prev));
        row[header] = `${best.score}/${best.total_q}`;
        totalEarned += best.score;
        totalPossible += best.total_q;
      } else {
        row[header] = "Not Attempted";
      }
    }

    row["Overall Percentage (%)"] =
      totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;
    return row;
  });

  return {
    ok: true,
    subject: {
      ...(subj as SubjectRecord),
      enrolled_count: enrollments.length,
      quiz_count: quizzes.length,
    },
    quizzes,
    enrollments,
    gradebookRows,
  };
}

export async function removeStudentFromSubjectAction(
  accessToken: string,
  subjectId: string,
  studentId: string
): Promise<{ ok: boolean; error?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("teacher_id")
    .eq("id", subjectId)
    .single();

  if (!subj || (!isAdmin && subj.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Access denied." };
  }

  const { error } = await supabaseAdmin
    .from("subject_enrollments")
    .delete()
    .eq("subject_id", subjectId)
    .eq("student_id", studentId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
