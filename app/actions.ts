"use server";

import { cookies, headers } from "next/headers";
import crypto from "crypto";
import {
  AttemptRecord,
  GradedAnswer,
  QuestionItem,
  QuizRecord,
  QuizSettings,
  SanitizedQuestion,
  SubjectEnrollmentRecord,
  SubjectRecord,
  UserProfile,
} from "@/lib/supabase";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  buildCompactAttemptPlan,
  gradeCompactAttempt,
  isQuizAvailableNow,
  mapCompactResponsesToDisplayAnswers,
  mapDisplayAnswersToCompactResponses,
  materializeSanitizedQuestions,
  reconstructAttemptAnswers,
} from "@/lib/quiz-engine";

const ADMIN_COOKIE_NAME = "quizatcase_admin_session";
const RATE_LIMIT_COOKIE_NAME = "quizatcase_admin_rl";

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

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
  return crypto.createHash("sha256").update(`quizatcase:${passcode}`).digest("hex");
}

async function resolveUserFromToken(accessToken?: string): Promise<UserProfile | null> {
  if (!accessToken) return null;
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(accessToken);
  if (authErr || !authData?.user) return null;

  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("*")
    .eq("id", authData.user.id)
    .single();

  return (prof as UserProfile) || null;
}

// ============================================================================
// 1. AUTHENTICATION (STEALTH ADMIN PASSCODE + FACULTY/STUDENT ROLE VERIFICATION)
// ============================================================================

export async function loginAsAdmin(passcode: string): Promise<{ ok: boolean; error?: string }> {
  const expectedPasscode = process.env.ADMIN_CREATOR_PASSCODE?.trim();
  const expectedToken = getExpectedSessionToken();

  if (!expectedPasscode || !expectedToken) {
    return {
      ok: false,
      error: "Server authentication is not configured.",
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
      error: `Too many failed attempts. Access locked for ${minsLeft} minute${minsLeft > 1 ? "s" : ""}.`,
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
        error: `Too many failed attempts. Access locked for ${minsLeft} minute${minsLeft > 1 ? "s" : ""}.`,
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
        error: "Too many failed attempts (5/5). Access locked for 15 minutes.",
      };
    }

    return {
      ok: false,
      error: "Invalid faculty credentials.",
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

export async function verifyTeacherAccountAction(
  accessToken: string
): Promise<{ ok: boolean; profile?: UserProfile; error?: string }> {
  const prof = await resolveUserFromToken(accessToken);
  if (!prof) {
    return { ok: false, error: "Invalid session." };
  }
  if (prof.role !== "teacher") {
    return {
      ok: false,
      error: "Access denied. This sign-in tab is restricted to authorized faculty accounts.",
    };
  }
  return { ok: true, profile: prof };
}

export async function getCurrentUserRoleAction(
  accessToken?: string
): Promise<{ role: "admin" | "teacher" | "student" | null; profile?: UserProfile }> {
  const isAdmin = await checkAdminSession();
  if (isAdmin) return { role: "admin" };

  const prof = await resolveUserFromToken(accessToken);
  if (!prof) return { role: null };
  return { role: prof.role, profile: prof };
}

// ============================================================================
// 2. SUPER ADMIN ACTIONS (MANAGE TEACHERS, STUDENTS, SUBJECTS & QUIZZES)
// ============================================================================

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
    user_metadata: {
      full_name: fullName,
      roll_no: payload.roll_no?.trim() || "",
      university: payload.university?.trim() || "CASE Islamabad",
      role: payload.role,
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

// ============================================================================
// 3. TEACHER SUBJECTS, ENROLLMENTS & QUIZ EDITOR ACTIONS
// ============================================================================

async function authorizeTeacherOrAdmin(accessToken?: string): Promise<{
  isAdmin: boolean;
  teacher: UserProfile | null;
}> {
  const isAdmin = await checkAdminSession();
  if (isAdmin) return { isAdmin: true, teacher: null };

  const prof = await resolveUserFromToken(accessToken);
  if (prof && prof.role === "teacher") {
    return { isAdmin: false, teacher: prof };
  }
  return { isAdmin: false, teacher: null };
}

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

  const [{ data: quizzesData }, { data: enrollData }] = await Promise.all([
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

  const studentIds = (enrollData || []).map((e: { student_id: string }) => e.student_id);
  const quizIds = (quizzesData || []).map((q: { id: string }) => q.id);

  const [{ data: studentProfiles }, { data: attemptsData }] = await Promise.all([
    studentIds.length > 0
      ? supabaseAdmin.from("profiles").select("*").in("id", studentIds)
      : Promise.resolve({ data: [] }),
    quizIds.length > 0
      ? supabaseAdmin.from("attempts").select("*").in("quiz_id", quizIds)
      : Promise.resolve({ data: [] }),
  ]);

  const profileMap = new Map<string, UserProfile>();
  ((studentProfiles || []) as UserProfile[]).forEach((p) => profileMap.set(p.id, p));

  const attemptCounts = new Map<string, number>();
  const allAttempts = (attemptsData || []) as AttemptRecord[];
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
      admin_code: String(q.admin_code || "monitor2026"),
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

  // Build Master Subject Gradebook rows (Best score per student per quiz)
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

    for (const qz of quizzes) {
      const completed = allAttempts.filter(
        (a) => a.user_id === enr.student_id && a.quiz_id === qz.id && a.status === "completed"
      );
      if (completed.length > 0) {
        const best = completed.reduce((prev, curr) => (curr.score > prev.score ? curr : prev));
        row[qz.title] = `${best.score}/${best.total_q}`;
        totalEarned += best.score;
        totalPossible += best.total_q;
      } else {
        row[qz.title] = "Not Attempted";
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

export async function createSubjectQuizAction(
  accessToken: string,
  payload: {
    subject_id: string;
    title: string;
    admin_code: string;
    questions: QuestionItem[];
    settings: QuizSettings;
    opens_at?: string | null;
    closes_at?: string | null;
  }
): Promise<{ ok: boolean; error?: string; quizId?: string }> {
  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(accessToken);
  if (!isAdmin && !teacher) return { ok: false, error: "Unauthorized." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("teacher_id, course_code")
    .eq("id", payload.subject_id)
    .single();

  if (!subj || (!isAdmin && subj.teacher_id !== teacher?.id)) {
    return { ok: false, error: "Subject not found or access denied." };
  }

  const { data, error } = await supabaseAdmin
    .from("quizzes")
    .insert({
      subject_id: payload.subject_id,
      teacher_id: subj.teacher_id,
      course_code: subj.course_code || "",
      title: payload.title.trim(),
      admin_code: payload.admin_code.trim() || "monitor2026",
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

  if (!payload.title.trim() || payload.questions.length === 0) {
    return { ok: false, error: "Quiz title and at least 1 valid question are required." };
  }

  const sanitizedSettings: QuizSettings = {
    ...payload.settings,
    questionCount: Math.min(Math.max(1, payload.settings.questionCount), payload.questions.length),
  };

  const { error } = await supabaseAdmin
    .from("quizzes")
    .update({
      title: payload.title.trim(),
      admin_code: payload.admin_code.trim() || "monitor2026",
      is_active: payload.is_active,
      opens_at: payload.opens_at || null,
      closes_at: payload.closes_at || null,
      questions: payload.questions,
      settings: sanitizedSettings,
    })
    .eq("id", quizId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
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

// ============================================================================
// 4. STUDENT SUBJECT ENROLLMENT, RESUMABLE EXAM & SERVER GRADING ACTIONS
// ============================================================================

export async function getSubjectByInviteCodeAction(inviteCode: string): Promise<{
  ok: boolean;
  error?: string;
  subject?: {
    id: string;
    course_code: string;
    title: string;
    section: string;
    description: string;
    teacher_name: string;
    is_invite_active: boolean;
  };
}> {
  const cleanCode = inviteCode.trim().toLowerCase();
  if (!cleanCode) return { ok: false, error: "Invalid invitation link." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("*")
    .eq("invite_code", cleanCode)
    .single();

  if (!subj) {
    return { ok: false, error: "Subject invitation link not found or expired." };
  }

  let teacherName = "Faculty Instructor";
  if (subj.teacher_id) {
    const { data: tProf } = await supabaseAdmin
      .from("profiles")
      .select("full_name")
      .eq("id", subj.teacher_id)
      .single();
    if (tProf?.full_name) teacherName = tProf.full_name;
  }

  return {
    ok: true,
    subject: {
      id: subj.id,
      course_code: subj.course_code || "",
      title: subj.title,
      section: subj.section || "",
      description: subj.description || "",
      teacher_name: teacherName,
      is_invite_active: Boolean(subj.is_invite_active),
    },
  };
}

export async function enrollStudentByInviteCodeAction(
  accessToken: string,
  inviteCodeInput: string
): Promise<{ ok: boolean; error?: string; subjectId?: string }> {
  const student = await resolveUserFromToken(accessToken);
  if (!student) return { ok: false, error: "Please sign in first." };
  if (student.role !== "student") {
    return { ok: false, error: "Only student accounts can enroll in subjects." };
  }

  // Extract invite code whether user pasted full URL or raw code
  const trimmed = inviteCodeInput.trim();
  const extracted = trimmed.includes("/join/")
    ? trimmed.split("/join/").pop()?.split(/[?#]/)[0] || ""
    : trimmed;
  const cleanCode = extracted.trim().toLowerCase();

  if (!cleanCode) return { ok: false, error: "Please enter a valid invite code or link." };

  const { data: subj } = await supabaseAdmin
    .from("subjects")
    .select("id, is_invite_active")
    .eq("invite_code", cleanCode)
    .single();

  if (!subj) {
    return { ok: false, error: "Invitation link is invalid." };
  }
  if (!subj.is_invite_active) {
    return { ok: false, error: "The instructor has paused enrollments for this subject." };
  }

  const { error } = await supabaseAdmin.from("subject_enrollments").upsert(
    {
      subject_id: subj.id,
      student_id: student.id,
    },
    { onConflict: "subject_id,student_id" }
  );

  if (error) return { ok: false, error: error.message };
  return { ok: true, subjectId: subj.id };
}

export async function getStudentSubjectsPortalAction(accessToken: string): Promise<{
  ok: boolean;
  error?: string;
  profile?: UserProfile;
  subjects?: SubjectRecord[];
  recentAttempts?: (AttemptRecord & { quiz_title?: string; subject_id?: string | null })[];
}> {
  const student = await resolveUserFromToken(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: enrollRows } = await supabaseAdmin
    .from("subject_enrollments")
    .select("subject_id, enrolled_at")
    .eq("student_id", student.id)
    .order("enrolled_at", { ascending: false });

  const subjectIds = (enrollRows || []).map((r: { subject_id: string }) => r.subject_id);

  const [{ data: subjectsData }, { data: quizzesData }, { data: attemptsData }] = await Promise.all([
    subjectIds.length > 0
      ? supabaseAdmin.from("subjects").select("*").in("id", subjectIds)
      : Promise.resolve({ data: [] }),
    subjectIds.length > 0
      ? supabaseAdmin.from("quizzes").select("id, subject_id, title").in("subject_id", subjectIds)
      : Promise.resolve({ data: [] }),
    supabaseAdmin
      .from("attempts")
      .select("*")
      .eq("user_id", student.id)
      .order("started_at", { ascending: false })
      .limit(25),
  ]);

  const teacherIds = Array.from(
    new Set(
      (subjectsData || [])
        .map((s: { teacher_id: string | null }) => s.teacher_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const { data: teacherProfs } =
    teacherIds.length > 0
      ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", teacherIds)
      : { data: [] };

  const teacherMap = new Map<string, string>();
  (teacherProfs || []).forEach((t: { id: string; full_name: string }) =>
    teacherMap.set(t.id, t.full_name)
  );

  const quizCountMap = new Map<string, number>();
  const quizMetaMap = new Map<string, { title: string; subject_id: string | null }>();
  (quizzesData || []).forEach((q: { id: string; subject_id: string | null; title: string }) => {
    if (q.subject_id) {
      quizCountMap.set(q.subject_id, (quizCountMap.get(q.subject_id) || 0) + 1);
    }
    quizMetaMap.set(q.id, { title: q.title, subject_id: q.subject_id });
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
    teacher_name: s.teacher_id ? teacherMap.get(String(s.teacher_id)) || "Instructor" : "Instructor",
    quiz_count: quizCountMap.get(String(s.id)) || 0,
  }));

  const recentAttempts = ((attemptsData || []) as AttemptRecord[]).map((a) => ({
    ...a,
    quiz_title: quizMetaMap.get(a.quiz_id)?.title || "Assessment",
    subject_id: quizMetaMap.get(a.quiz_id)?.subject_id || null,
  }));

  return { ok: true, profile: student, subjects, recentAttempts };
}

export async function getStudentSubjectQuizzesAction(
  accessToken: string,
  subjectId: string
): Promise<{
  ok: boolean;
  error?: string;
  profile?: UserProfile;
  subject?: SubjectRecord;
  quizzes?: QuizRecord[];
  attempts?: AttemptRecord[];
}> {
  const student = await resolveUserFromToken(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: enrollment } = await supabaseAdmin
    .from("subject_enrollments")
    .select("id")
    .eq("subject_id", subjectId)
    .eq("student_id", student.id)
    .single();

  if (!enrollment) {
    return { ok: false, error: "You are not enrolled in this subject." };
  }

  const [{ data: subj }, { data: quizzesData }] = await Promise.all([
    supabaseAdmin.from("subjects").select("*").eq("id", subjectId).single(),
    supabaseAdmin
      .from("quizzes")
      .select("id, subject_id, teacher_id, title, course_code, is_active, opens_at, closes_at, settings, created_at")
      .eq("subject_id", subjectId)
      .order("created_at", { ascending: false }),
  ]);

  if (!subj) return { ok: false, error: "Subject not found." };

  const quizIds = (quizzesData || []).map((q: { id: string }) => q.id);
  const { data: attemptsData } =
    quizIds.length > 0
      ? await supabaseAdmin
          .from("attempts")
          .select("*")
          .eq("user_id", student.id)
          .in("quiz_id", quizIds)
          .order("started_at", { ascending: false })
      : { data: [] };

  let teacherName = "Instructor";
  if (subj.teacher_id) {
    const { data: tProf } = await supabaseAdmin
      .from("profiles")
      .select("full_name")
      .eq("id", subj.teacher_id)
      .single();
    if (tProf?.full_name) teacherName = tProf.full_name;
  }

  const quizzes: QuizRecord[] = (quizzesData || []).map((q: Record<string, unknown>) => ({
    id: String(q.id),
    subject_id: subjectId,
    teacher_id: (q.teacher_id as string | null) || null,
    title: String(q.title),
    course_code: String(q.course_code || subj.course_code || ""),
    admin_code: "",
    is_active: Boolean(q.is_active),
    opens_at: (q.opens_at as string | null) || null,
    closes_at: (q.closes_at as string | null) || null,
    questions: [],
    settings: q.settings as QuizSettings,
    created_at: String(q.created_at),
  }));

  return {
    ok: true,
    profile: student,
    subject: { ...(subj as SubjectRecord), teacher_name: teacherName },
    quizzes,
    attempts: (attemptsData || []) as AttemptRecord[],
  };
}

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
  } | null;
  latestCompleted?: {
    score: number;
    totalQ: number;
    tabSwitches: number;
    gradedList: GradedAnswer[];
  } | null;
}> {
  const student = await resolveUserFromToken(accessToken);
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
  const { data: inProgressList } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "in_progress")
    .order("started_at", { ascending: false })
    .limit(1);

  let resumableAttempt: {
    id: string;
    currentQ: number;
    totalQ: number;
    secondsLeft: number | null;
  } | null = null;

  if (inProgressList && inProgressList.length > 0) {
    const activeAtt = inProgressList[0] as AttemptRecord;
    const now = Date.now();
    const expired =
      activeAtt.expires_at !== null &&
      activeAtt.expires_at !== undefined &&
      new Date(activeAtt.expires_at).getTime() <= now;

    if (expired || !settings.allowResume) {
      // Auto-finalize expired or non-resumable interrupted attempt on server
      const graded = gradeCompactAttempt(
        bank,
        Array.isArray(activeAtt.order_map) ? activeAtt.order_map : [],
        Array.isArray(activeAtt.opt_orders) ? activeAtt.opt_orders : [],
        Array.isArray(activeAtt.responses) ? activeAtt.responses : []
      );
      await supabaseAdmin
        .from("attempts")
        .update({
          status: "completed",
          score: graded.score,
          submitted_at: new Date().toISOString(),
        })
        .eq("id", activeAtt.id);
    } else {
      const secsLeft = activeAtt.expires_at
        ? Math.max(1, Math.floor((new Date(activeAtt.expires_at).getTime() - now) / 1000))
        : null;
      resumableAttempt = {
        id: activeAtt.id,
        currentQ: activeAtt.current_q || 1,
        totalQ: activeAtt.total_q || 1,
        secondsLeft: secsLeft,
      };
    }
  }

  const { data: completedList } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "completed")
    .order("submitted_at", { ascending: false })
    .limit(1);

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
  const student = await resolveUserFromToken(accessToken);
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
  const { data: inProgressList } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "in_progress")
    .order("started_at", { ascending: false })
    .limit(1);

  if (inProgressList && inProgressList.length > 0) {
    const activeAtt = inProgressList[0] as AttemptRecord;
    const now = Date.now();
    const expired =
      activeAtt.expires_at !== null &&
      activeAtt.expires_at !== undefined &&
      new Date(activeAtt.expires_at).getTime() <= now;

    if (!expired && settings.allowResume && Array.isArray(activeAtt.order_map) && activeAtt.order_map.length > 0) {
      const sanitized = materializeSanitizedQuestions(
        bank,
        activeAtt.order_map,
        Array.isArray(activeAtt.opt_orders) ? activeAtt.opt_orders : [],
        allowExplanation
      );
      const restoredAnswers = mapCompactResponsesToDisplayAnswers(
        bank,
        activeAtt.order_map,
        Array.isArray(activeAtt.opt_orders) ? activeAtt.opt_orders : [],
        Array.isArray(activeAtt.responses) ? activeAtt.responses : []
      );
      const secsLeft = activeAtt.expires_at
        ? Math.max(1, Math.floor((new Date(activeAtt.expires_at).getTime() - now) / 1000))
        : null;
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
        secondsLeft: secsLeft,
        tabSwitches: activeAtt.tab_switches || 0,
      };
    }

    // Otherwise finalize old in_progress attempt before starting fresh
    const graded = gradeCompactAttempt(
      bank,
      Array.isArray(activeAtt.order_map) ? activeAtt.order_map : [],
      Array.isArray(activeAtt.opt_orders) ? activeAtt.opt_orders : [],
      Array.isArray(activeAtt.responses) ? activeAtt.responses : []
    );
    await supabaseAdmin
      .from("attempts")
      .update({
        status: "completed",
        score: graded.score,
        submitted_at: new Date().toISOString(),
      })
      .eq("id", activeAtt.id);
  }

  // 2. Enforce retake policy if student already completed an attempt
  const { data: priorCompleted } = await supabaseAdmin
    .from("attempts")
    .select("id")
    .eq("quiz_id", quizId)
    .eq("user_id", student.id)
    .eq("status", "completed")
    .limit(1);

  if (priorCompleted && priorCompleted.length > 0 && !settings.allowRetakes) {
    return { ok: false, error: "Retakes are disabled for this assessment." };
  }

  // 3. Build new compact attempt plan (< 600 bytes)
  const { orderMap, optOrders, responses } = buildCompactAttemptPlan(bank, settings);
  const sanitized = materializeSanitizedQuestions(bank, orderMap, optOrders, allowExplanation);

  const timerMinutes = Number(settings.timerMinutes || 0);
  const expiresAt =
    timerMinutes > 0 ? new Date(Date.now() + timerMinutes * 60 * 1000).toISOString() : null;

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
      opt_orders: optOrders,
      responses,
      expires_at: expiresAt,
      answers: [],
    })
    .select("id")
    .single();

  if (insertErr || !inserted) {
    return { ok: false, error: insertErr?.message || "Failed to start exam session." };
  }

  return {
    ok: true,
    mode: "started",
    attemptId: inserted.id,
    questions: sanitized,
    currentIndex: 0,
    restoredAnswers: {},
    secondsLeft: timerMinutes > 0 ? timerMinutes * 60 : null,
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
): Promise<{ ok: boolean; expired?: boolean }> {
  const student = await resolveUserFromToken(accessToken);
  if (!student) return { ok: false };

  const { data: attempt } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("id", payload.attemptId)
    .single();

  if (!attempt || attempt.user_id !== student.id || attempt.status !== "in_progress") {
    return { ok: false };
  }

  if (attempt.expires_at && new Date(attempt.expires_at).getTime() <= Date.now()) {
    return { ok: false, expired: true };
  }

  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("questions")
    .eq("id", attempt.quiz_id)
    .single();

  const bank: QuestionItem[] = Array.isArray(quiz?.questions) ? quiz.questions : [];
  const compactResponses = mapDisplayAnswersToCompactResponses(
    bank,
    Array.isArray(attempt.order_map) ? attempt.order_map : [],
    Array.isArray(attempt.opt_orders) ? attempt.opt_orders : [],
    payload.displayAnswers
  );

  const safeTabSwitches = Math.max(
    Number(attempt.tab_switches || 0),
    Number(payload.tabSwitches || 0)
  );

  await supabaseAdmin
    .from("attempts")
    .update({
      current_q: Math.max(1, payload.currentQ),
      responses: compactResponses,
      tab_switches: safeTabSwitches,
    })
    .eq("id", payload.attemptId);

  return { ok: true };
}

export async function getQuestionExplanationAction(
  accessToken: string,
  payload: {
    attemptId: string;
    qIndex: number;
  }
): Promise<{ ok: boolean; error?: string; explanation?: string }> {
  const student = await resolveUserFromToken(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const { data: attempt } = await supabaseAdmin
    .from("attempts")
    .select("quiz_id, user_id")
    .eq("id", payload.attemptId)
    .single();

  if (!attempt || attempt.user_id !== student.id) {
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

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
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
  }
): Promise<{
  ok: boolean;
  error?: string;
  score?: number;
  totalQ?: number;
  gradedList?: GradedAnswer[];
}> {
  const student = await resolveUserFromToken(accessToken);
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

  const bank: QuestionItem[] = Array.isArray(quiz?.questions) ? quiz.questions : [];
  const showReview = Boolean(quiz?.settings?.showReviewAfterSubmit);

  if (attempt.status === "completed") {
    return {
      ok: true,
      score: attempt.score,
      totalQ: attempt.total_q,
      gradedList: showReview ? reconstructAttemptAnswers(attempt as AttemptRecord, bank) : [],
    };
  }

  const orderMap: number[] = Array.isArray(attempt.order_map) ? attempt.order_map : [];
  const optOrders: number[][] = Array.isArray(attempt.opt_orders) ? attempt.opt_orders : [];
  const compactResponses = mapDisplayAnswersToCompactResponses(
    bank,
    orderMap,
    optOrders,
    payload.displayAnswers
  );

  const { score, totalQ, gradedList } = gradeCompactAttempt(
    bank,
    orderMap,
    optOrders,
    compactResponses
  );

  const finalTabSwitches = Math.max(
    Number(attempt.tab_switches || 0),
    Number(payload.tabSwitches || 0)
  );

  const { error: updateErr } = await supabaseAdmin
    .from("attempts")
    .update({
      status: "completed",
      current_q: totalQ,
      score,
      responses: compactResponses,
      tab_switches: finalTabSwitches,
      submitted_at: new Date().toISOString(),
    })
    .eq("id", payload.attemptId);

  if (updateErr) return { ok: false, error: updateErr.message };

  return {
    ok: true,
    score,
    totalQ,
    gradedList: showReview ? gradedList : [],
  };
}

// ============================================================================
// 5. LIVE TELEMETRY MONITOR ACTIONS (ADMIN, OWNING TEACHER, OR INVIGILATOR)
// ============================================================================

export async function getMonitorSessionDataAction(payload: {
  quizId: string;
  accessToken?: string;
  monitorPasscode?: string;
}): Promise<{
  ok: boolean;
  locked?: boolean;
  error?: string;
  quiz?: QuizRecord;
  attempts?: AttemptRecord[];
}> {
  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("*")
    .eq("id", payload.quizId)
    .single();

  if (!quiz) return { ok: false, error: "Quiz not found." };

  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(payload.accessToken);
  const isOwningTeacher = Boolean(teacher && quiz.teacher_id === teacher.id);
  const isPasscodeMatch =
    Boolean(payload.monitorPasscode) &&
    payload.monitorPasscode!.trim() === String(quiz.admin_code || "").trim();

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

  const { data: attemptsData } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("quiz_id", payload.quizId)
    .order("started_at", { ascending: false });

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  const attempts: AttemptRecord[] = ((attemptsData || []) as AttemptRecord[]).map((att) => ({
    ...att,
    answers: att.status === "completed" ? reconstructAttemptAnswers(att, bank) : [],
  }));

  return {
    ok: true,
    locked: false,
    quiz: safeQuiz,
    attempts,
  };
}

export async function monitorAttemptControlAction(payload: {
  quizId: string;
  attemptId: string;
  actionType: "force_submit" | "reset_attempt";
  accessToken?: string;
  monitorPasscode?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { data: quiz } = await supabaseAdmin
    .from("quizzes")
    .select("teacher_id, admin_code, questions")
    .eq("id", payload.quizId)
    .single();

  if (!quiz) return { ok: false, error: "Quiz not found." };

  const { isAdmin, teacher } = await authorizeTeacherOrAdmin(payload.accessToken);
  const isOwningTeacher = Boolean(teacher && quiz.teacher_id === teacher.id);
  const isPasscodeMatch =
    Boolean(payload.monitorPasscode) &&
    payload.monitorPasscode!.trim() === String(quiz.admin_code || "").trim();

  if (!isAdmin && !isOwningTeacher && !isPasscodeMatch) {
    return { ok: false, error: "Unauthorized." };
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

  // Force-submit in_progress attempt using saved compact responses
  const { data: att } = await supabaseAdmin
    .from("attempts")
    .select("*")
    .eq("id", payload.attemptId)
    .eq("quiz_id", payload.quizId)
    .single();

  if (!att) return { ok: false, error: "Attempt not found." };

  const bank: QuestionItem[] = Array.isArray(quiz.questions) ? quiz.questions : [];
  const graded = gradeCompactAttempt(
    bank,
    Array.isArray(att.order_map) ? att.order_map : [],
    Array.isArray(att.opt_orders) ? att.opt_orders : [],
    Array.isArray(att.responses) ? att.responses : []
  );

  const { error: updErr } = await supabaseAdmin
    .from("attempts")
    .update({
      status: "completed",
      current_q: graded.totalQ || att.total_q,
      score: graded.score,
      submitted_at: new Date().toISOString(),
    })
    .eq("id", payload.attemptId);

  if (updErr) return { ok: false, error: updErr.message };
  return { ok: true };
}