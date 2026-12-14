"use client";
import { Suspense } from "react";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  enrollStudentByInviteCodeAction,
  getSubjectByInviteCodeAction,
} from "@/app/actions/student-subjects";
import { getCurrentUserRoleAction } from "@/app/actions/auth";
import {
  BookOpen,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  UserCheck,
  GraduationCap,
} from "lucide-react";

function JoinSubjectPageInner() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [enrolledSuccess, setEnrolledSuccess] = useState(false);

  const [subject, setSubject] = useState<{
    id: string;
    course_code: string;
    title: string;
    section: string;
    description: string;
    teacher_name: string;
    is_invite_active: boolean;
  } | null>(null);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<"admin" | "teacher" | "student" | null>(null);

  useEffect(() => {
    async function initInvite() {
      if (!code) return;

      const [subjRes, { data: { session } }] = await Promise.all([
        getSubjectByInviteCodeAction(code),
        supabase.auth.getSession(),
      ]);

      if (!subjRes.ok || !subjRes.subject) {
        setErrorMsg(subjRes.error || "Invalid invitation link.");
        setLoading(false);
        return;
      }

      setSubject(subjRes.subject);

      if (session?.access_token) {
        setSessionToken(session.access_token);
        const roleInfo = await getCurrentUserRoleAction(session.access_token);
        setUserRole(roleInfo.role);

        // Auto-enroll signed-in student if invite link is active
        if (roleInfo.role === "student" && subjRes.subject.is_invite_active) {
          setEnrolling(true);
          const enrollRes = await enrollStudentByInviteCodeAction(session.access_token, code);
          setEnrolling(false);

          if (enrollRes.ok && enrollRes.subjectId) {
            setEnrolledSuccess(true);
            setTimeout(() => {
              router.replace(`/dashboard/subjects/${enrollRes.subjectId}`);
            }, 900);
          } else {
            setErrorMsg(enrollRes.error || "Failed to enroll in subject.");
          }
        }
      }

      setLoading(false);
    }

    initInvite();
  }, [code, router]);

  const handleManualEnroll = async () => {
    if (!sessionToken || !code) return;
    setEnrolling(true);
    setErrorMsg("");

    const res = await enrollStudentByInviteCodeAction(sessionToken, code);
    setEnrolling(false);

    if (res.ok && res.subjectId) {
      setEnrolledSuccess(true);
      router.replace(`/dashboard/subjects/${res.subjectId}`);
    } else {
      setErrorMsg(res.error || "Could not join subject.");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Verifying course invitation...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-950 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="font-bold text-slate-900">Quiz @ Case</span>
          </Link>
        </div>
      </header>

      <div className="max-w-md w-full mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-7 shadow-xs space-y-6">
          {!subject ? (
            <div className="text-center space-y-4">
              <AlertCircle className="w-11 h-11 text-rose-600 mx-auto" />
              <h1 className="text-xl font-bold text-slate-900">Invalid Invitation Link</h1>
              <p className="text-xs text-slate-500">{errorMsg}</p>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
              >
                Return to Quiz @ Case Home
              </Link>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md">
                  <GraduationCap className="w-3.5 h-3.5" />
                  {subject.course_code || "Course Invitation"}
                  {subject.section ? ` • ${subject.section}` : ""}
                </div>
                <h1 className="text-2xl font-bold text-slate-900">{subject.title}</h1>
                <p className="text-xs text-slate-500">
                  Instructor: <strong className="text-slate-800">{subject.teacher_name}</strong>
                </p>
                {subject.description && (
                  <p className="text-xs text-slate-600 pt-1 leading-relaxed">
                    {subject.description}
                  </p>
                )}
              </div>

              {errorMsg && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
                  {errorMsg}
                </div>
              )}

              {enrolledSuccess ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-sm font-bold text-emerald-900">Enrolled Successfully</p>
                  <p className="text-xs text-emerald-700">Opening course quizzes...</p>
                </div>
              ) : !subject.is_invite_active ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900">
                  Enrollments for this subject are currently paused by the instructor.
                </div>
              ) : userRole === "student" ? (
                <button
                  onClick={handleManualEnroll}
                  disabled={enrolling}
                  className="w-full bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
                >
                  <UserCheck className="w-4 h-4" />
                  {enrolling ? "Enrolling in Subject..." : "Join Subject & View Quizzes"}
                </button>
              ) : userRole === "teacher" || userRole === "admin" ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 p-3 rounded-xl">
                    You are signed in with a Faculty/Admin account. Share this URL with students so
                    they can enroll.
                  </p>
                  <Link
                    href={userRole === "admin" ? "/admin" : "/teacher"}
                    className="w-full bg-blue-950 text-white font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5"
                  >
                    Go to Console <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <Link
                    href={`/?next=${encodeURIComponent(`/join/${code}`)}`}
                    className="w-full bg-blue-950 hover:bg-blue-900 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
                  >
                    Sign In as Student to Join <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    href={`/?mode=register&next=${encodeURIComponent(`/join/${code}`)}`}
                    className="w-full bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center transition"
                  >
                    New Student? Create Account &amp; Join
                  </Link>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-400">
        Quiz @ Case
      </footer>
    </main>
  );
}

export default function JoinSubjectPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">Loading...</div>}>
      <JoinSubjectPageInner />
    </Suspense>
  );
}