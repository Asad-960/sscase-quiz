"use server";

import type { QuizRecord, QuizSettings, SubjectRecord, UserProfile } from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkAdminSession } from "@/lib/server/auth";

export async function getAdminOverviewAction(): Promise<{
  ok: boolean;
  error?: string;
  teachers?: UserProfile[];
  students?: UserProfile[];
  subjects?: SubjectRecord[];
  quizzes?: QuizRecord[];
}> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const [
    { data: profilesData },
    { data: subjectsData },
    { data: enrollmentsData },
    { data: quizzesData },
    { data: attemptsData },
  ] = await Promise.all([
    supabaseAdmin.from("profiles").select("*").order("created_at", { ascending: false }),
    supabaseAdmin.from("subjects").select("*").order("created_at", { ascending: false }),
    supabaseAdmin.from("subject_enrollments").select("subject_id"),
    supabaseAdmin
      .from("quizzes")
      .select("id, subject_id, teacher_id, title, course_code, admin_code, is_active, opens_at, closes_at, settings, created_at, questions")
      .order("created_at", { ascending: false }),
    supabaseAdmin.from("attempts").select("quiz_id"),
  ]);

  const allProfiles = (profilesData || []) as UserProfile[];
  const teachers = allProfiles.filter((p) => p.role === "teacher");
  const students = allProfiles.filter((p) => p.role === "student");

  const teacherNameMap = new Map<string, string>();
  teachers.forEach((t) => teacherNameMap.set(t.id, t.full_name));

  const enrollCounts = new Map<string, number>();
  (enrollmentsData || []).forEach((row: { subject_id: string }) => {
    enrollCounts.set(row.subject_id, (enrollCounts.get(row.subject_id) || 0) + 1);
  });

  const quizCountsPerSubject = new Map<string, number>();
  const attemptCountsPerQuiz = new Map<string, number>();
  (attemptsData || []).forEach((row: { quiz_id: string }) => {
    attemptCountsPerQuiz.set(row.quiz_id, (attemptCountsPerQuiz.get(row.quiz_id) || 0) + 1);
  });

  const quizzes: QuizRecord[] = (quizzesData || []).map((q: Record<string, unknown>) => {
    const subjId = (q.subject_id as string | null) || null;
    if (subjId) {
      quizCountsPerSubject.set(subjId, (quizCountsPerSubject.get(subjId) || 0) + 1);
    }
    const qArr = Array.isArray(q.questions) ? q.questions : [];
    return {
      id: String(q.id),
      subject_id: subjId,
      teacher_id: (q.teacher_id as string | null) || null,
      title: String(q.title),
      course_code: String(q.course_code || ""),
      admin_code: String(q.admin_code || "monitor2026"),
      is_active: Boolean(q.is_active),
      opens_at: (q.opens_at as string | null) || null,
      closes_at: (q.closes_at as string | null) || null,
      questions: [],
      settings: q.settings as QuizSettings,
      created_at: String(q.created_at),
      attempt_count: attemptCountsPerQuiz.get(String(q.id)) || 0,
      question_pool_size: qArr.length,
    };
  });

  const subjects: SubjectRecord[] = (subjectsData || []).map((s: Record<string, unknown>) => ({
    id: String(s.id),
    teacher_id: (s.teacher_id as string | null) || null,
    course_code: String(s.course_code || ""),
    title: String(s.title),
    section: String(s.section || ""),
    description: String(s.description || ""),
    invite_code: String(s.invite_code),
    is_invite_active: Boolean(s.is_invite_active),
    created_at: String(s.created_at),
    teacher_name: s.teacher_id ? teacherNameMap.get(String(s.teacher_id)) || "Teacher" : "Unassigned",
    enrolled_count: enrollCounts.get(String(s.id)) || 0,
    quiz_count: quizCountsPerSubject.get(String(s.id)) || 0,
  }));

  return { ok: true, teachers, students, subjects, quizzes };
}

export async function adminCreateUserAction(payload: {
  role: "teacher" | "student";
  full_name: string;
  email: string;
  password: string;
  roll_no?: string;
  university?: string;
  department?: string;
  employee_id?: string;
  phone?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  if (payload.role !== "teacher" && payload.role !== "student") return { ok: false, error: "Invalid account role." };
  const fullName = payload.full_name.trim();
  const email = payload.email.trim().toLowerCase();
  const password = payload.password;

  if (!fullName || !email || password.length < 6) {
    return {
      ok: false,
      error: "Full Name, Email, and a Password (min 6 characters) are required.",
    };
  }

  const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: payload.role },
    user_metadata: {
      full_name: fullName,
      roll_no: payload.roll_no?.trim() || "",
      university: payload.university?.trim() || "CASE Islamabad",
    },
  });

  if (createErr || !created?.user) {
    return { ok: false, error: createErr?.message || "Failed to create user account." };
  }

  const { error: profErr } = await supabaseAdmin.from("profiles").upsert({
    id: created.user.id,
    full_name: fullName,
    email,
    role: payload.role,
    roll_no: payload.roll_no?.trim() || "",
    university: payload.university?.trim() || "CASE Islamabad",
    department: payload.department?.trim() || "",
    employee_id: payload.employee_id?.trim() || "",
    phone: payload.phone?.trim() || "",
  });

  if (profErr) {
    return { ok: false, error: profErr.message };
  }

  return { ok: true };
}

export async function adminUpdateUserAction(payload: {
  userId: string;
  full_name: string;
  email: string;
  password?: string;
  roll_no?: string;
  university?: string;
  department?: string;
  employee_id?: string;
  phone?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const fullName = payload.full_name.trim();
  const email = payload.email.trim().toLowerCase();
  if (!fullName || !email) {
    return { ok: false, error: "Name and Email are required." };
  }

  const authUpdate: {
    email: string;
    email_confirm: boolean;
    password?: string;
    user_metadata: Record<string, string>;
  } = {
    email,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      roll_no: payload.roll_no?.trim() || "",
      university: payload.university?.trim() || "",
    },
  };

  if (payload.password && payload.password.trim().length > 0) {
    if (payload.password.trim().length < 6) {
      return { ok: false, error: "New password must be at least 6 characters." };
    }
    authUpdate.password = payload.password.trim();
  }

  const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(
    payload.userId,
    authUpdate
  );
  if (authErr) return { ok: false, error: authErr.message };

  const { error: profErr } = await supabaseAdmin
    .from("profiles")
    .update({
      full_name: fullName,
      email,
      roll_no: payload.roll_no?.trim() || "",
      university: payload.university?.trim() || "",
      department: payload.department?.trim() || "",
      employee_id: payload.employee_id?.trim() || "",
      phone: payload.phone?.trim() || "",
    })
    .eq("id", payload.userId);

  if (profErr) return { ok: false, error: profErr.message };
  return { ok: true };
}

export async function adminDeleteUserAction(
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function adminDeleteSubjectAction(
  subjectId: string
): Promise<{ ok: boolean; error?: string }> {
  const isAdmin = await checkAdminSession();
  if (!isAdmin) return { ok: false, error: "Unauthorized." };

  const { error } = await supabaseAdmin.from("subjects").delete().eq("id", subjectId);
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
