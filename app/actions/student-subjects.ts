"use server";

import type { AttemptRecord, QuizRecord, QuizSettings, SubjectRecord, UserProfile } from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { resolveUserFromToken, resolveStudent } from "@/lib/server/auth";
import { ATTEMPT_SUMMARY, publicAttempt } from "@/lib/server/attempts";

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
  const student = await resolveStudent(accessToken);
  if (!student) return { ok: false, error: "Unauthorized." };

  const recentAttemptsQuery = supabaseAdmin
    .from("attempts")
    .select(ATTEMPT_SUMMARY)
    .eq("user_id", student.id)
    .order("started_at", { ascending: false })
    .limit(25);

  const [{ data: enrollRows }, { data: attemptsData }] = await Promise.all([
    supabaseAdmin.from("subject_enrollments").select("subject_id")
      .eq("student_id", student.id)
      .order("enrolled_at", { ascending: false }),
    recentAttemptsQuery,
  ]);

  const subjectIds = (enrollRows || []).map((row) => row.subject_id);

  const [subjectDetails, { data: quizzesData }] = await Promise.all([
    (async () => {
      if (!subjectIds.length) return { subjects: [], teacherNames: new Map<string, string>() };

      const { data } = await supabaseAdmin.from("subjects")
        .select("id, teacher_id, course_code, title, section, description, invite_code, is_invite_active, created_at")
        .in("id", subjectIds);
      const subjects = data || [];
      const teacherIds = [...new Set(subjects.map((subject) => subject.teacher_id).filter(Boolean))];
      const { data: teachers } = teacherIds.length
        ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", teacherIds)
        : { data: [] };
      const teacherNames = new Map<string, string>((teachers || []).map((teacher) => [teacher.id, teacher.full_name]));
      return { subjects, teacherNames };
    })(),
    subjectIds.length
      ? supabaseAdmin.from("quizzes").select("id, subject_id, title").in("subject_id", subjectIds)
      : Promise.resolve({ data: [] }),
  ]);

  const quizCountMap = new Map<string, number>();
  const quizMetaMap = new Map<string, { title: string; subject_id: string | null }>();
  (quizzesData || []).forEach((q: { id: string; subject_id: string | null; title: string }) => {
    if (q.subject_id) {
      quizCountMap.set(q.subject_id, (quizCountMap.get(q.subject_id) || 0) + 1);
    }
    quizMetaMap.set(q.id, { title: q.title, subject_id: q.subject_id });
  });

  const subjects: SubjectRecord[] = subjectDetails.subjects.map((s: Record<string, unknown>) => ({
    id: String(s.id),
    teacher_id: (s.teacher_id as string | null) || null,
    course_code: String(s.course_code || ""),
    title: String(s.title),
    section: String(s.section || ""),
    description: String(s.description || ""),
    invite_code: String(s.invite_code),
    is_invite_active: Boolean(s.is_invite_active),
    created_at: String(s.created_at),
    teacher_name: subjectDetails.teacherNames.get(String(s.teacher_id)) || "Instructor",
    quiz_count: quizCountMap.get(String(s.id)) || 0,
  }));

  const recentAttempts = ((attemptsData || []) as AttemptRecord[]).map((a) => ({
    ...publicAttempt(a),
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
  const student = await resolveStudent(accessToken);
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
  const [{ data: attemptsData }, { data: teacher }] = await Promise.all([
    quizIds.length
      ? supabaseAdmin.from("attempts").select(ATTEMPT_SUMMARY)
        .eq("user_id", student.id).in("quiz_id", quizIds)
        .order("started_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    subj.teacher_id
      ? supabaseAdmin.from("profiles").select("full_name").eq("id", subj.teacher_id).single()
      : Promise.resolve({ data: null }),
  ]);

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
    subject: { ...(subj as SubjectRecord), teacher_name: teacher?.full_name || "Instructor" },
    quizzes,
    attempts: ((attemptsData || []) as AttemptRecord[]).map((attempt) => publicAttempt(attempt)),
  };
}
