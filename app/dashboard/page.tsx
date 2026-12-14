"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { AttemptRecord, SubjectRecord, UserProfile } from "@/lib/types";
import {
  enrollStudentByInviteCodeAction,
  getStudentSubjectsPortalAction,
} from "@/app/actions/student-subjects";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  LogOut,
  Plus,
} from "lucide-react";

export default function StudentSubjectsDashboard() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState("");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [recentAttempts, setRecentAttempts] = useState<
    (AttemptRecord & { quiz_title?: string; subject_id?: string | null })[]
  >([]);

  const [inviteInput, setInviteInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");

  const loadPortal = useCallback(async (token: string) => {
    const res = await getStudentSubjectsPortalAction(token);
    if (!res.ok || !res.profile) {
      router.replace("/");
      return;
    }
    setProfile(res.profile);
    setSubjects(res.subjects || []);
    setRecentAttempts(res.recentAttempts || []);
  }, [router]);

  useEffect(() => {
    async function init() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        router.replace("/");
        return;
      }

      setAccessToken(session.access_token);
      await loadPortal(session.access_token);
      setLoading(false);
    }

    init();
  }, [router, loadPortal]);

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim() || !accessToken) return;
    setJoining(true);
    setJoinError("");

    const res = await enrollStudentByInviteCodeAction(accessToken, inviteInput);
    setJoining(false);

    if (!res.ok || !res.subjectId) {
      setJoinError(res.error || "Invalid invitation link or code.");
      return;
    }

    setInviteInput("");
    router.push(`/dashboard/subjects/${res.subjectId}`);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Student Portal...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-950 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight">Quiz @ Case</span>
              <span className="ml-2 hidden text-[11px] font-semibold uppercase sm:inline tracking-wider bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded">
                Student Portal
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right">
              <div className="text-xs font-bold text-slate-900">{profile.full_name}</div>
              <div className="text-[11px] font-mono text-slate-500">
                {profile.roll_no} • {profile.university}
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white min-h-11 shrink-0 px-3 rounded-lg flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-6 sm:py-8 sm:space-y-8">
        {/* Join Subject via Invitation Link / Code */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-slate-900">Enrolled Course Subjects</h1>
            <p className="text-xs text-slate-500">
              Open a subject to view its assessments, or paste an instructor invitation link below.
            </p>
          </div>

          <form onSubmit={handleJoinByCode} className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto">
            <input
              type="text"
              placeholder="Paste invite link or code..."
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              className="px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-300 focus:border-blue-950 focus:outline-none rounded-xl text-base sm:w-64 sm:text-sm"
            />
            <button
              type="submit"
              disabled={joining || !inviteInput.trim()}
              className="bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white text-xs font-semibold min-h-11 px-4 py-2.5 rounded-xl flex items-center justify-center gap-1.5 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {joining ? "Joining..." : "Join Subject"}
            </button>
          </form>
        </div>

        {joinError && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-4 py-3 rounded-xl">
            {joinError}
          </div>
        )}

        {/* Enrolled Subjects Grid */}
        {subjects.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-14 text-center space-y-2">
            <GraduationCap className="w-10 h-10 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">Not enrolled in any subjects yet.</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Open the invitation link shared by your instructor or paste the invite code above to
              access your course quizzes.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {subjects.map((subj) => (
              <div
                key={subj.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-4 shadow-2xs"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-xs text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                      {subj.course_code || "COURSE"}
                      {subj.section ? ` • ${subj.section}` : ""}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">
                      {subj.quiz_count ?? 0} Quizzes
                    </span>
                  </div>

                  <h2 className="font-bold text-lg text-slate-900 leading-snug">{subj.title}</h2>
                  <p className="text-xs text-slate-500">Instructor: {subj.teacher_name}</p>
                </div>

                <Link
                  href={`/dashboard/subjects/${subj.id}`}
                  className="w-full bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition"
                >
                  Open Subject Quizzes <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
          </div>
        )}

        {/* Recent Assessment Activity */}
        {recentAttempts.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h2 className="font-bold text-xs uppercase tracking-wider text-slate-600">
                Recent Assessment Activity
              </h2>
            </div>
            <ul className="divide-y divide-slate-100">
              {recentAttempts.map((attempt) => {
                const completed = attempt.status === "completed";
                const percentage = attempt.total_q > 0 ? Math.round(attempt.score / attempt.total_q * 100) : 0;
                return (
                  <li key={attempt.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:px-5">
                    <p className="col-span-2 font-semibold [overflow-wrap:anywhere] sm:col-span-1">{attempt.quiz_title}</p>
                    <div className="col-start-1 row-start-2 text-xs sm:col-start-2 sm:row-start-1">
                      {completed ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="size-3.5 shrink-0" /> {attempt.score}/{attempt.total_q} ({percentage}%)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                          <Clock className="size-3.5 shrink-0" /> In progress (Q{attempt.current_q}/{attempt.total_q})
                        </span>
                      )}
                    </div>
                    <p className="col-start-1 row-start-3 text-xs text-slate-500 sm:col-start-3 sm:row-start-1">
                      {new Date(attempt.started_at).toLocaleDateString()}
                    </p>
                    <Link
                      href={`/quiz/${attempt.quiz_id}`}
                      className="col-start-2 row-span-2 row-start-2 inline-flex min-h-11 items-center self-center rounded-lg px-2 text-xs font-semibold text-blue-950 hover:bg-slate-100 hover:underline sm:col-start-4 sm:row-span-1 sm:row-start-1"
                    >
                      {completed ? "View Result" : "Open Quiz"}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}
