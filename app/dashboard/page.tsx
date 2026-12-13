"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AttemptRecord, SubjectRecord, UserProfile, supabase } from "@/lib/supabase";
import {
  enrollStudentByInviteCodeAction,
  getStudentSubjectsPortalAction,
} from "../actions";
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
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-950 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight">Quiz @ Case</span>
              <span className="ml-2 text-[11px] font-semibold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded">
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
              className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white px-3 py-2 rounded-lg flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Join Subject via Invitation Link / Code */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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
              className="px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-300 focus:border-blue-950 focus:outline-none rounded-xl text-xs sm:w-64"
            />
            <button
              type="submit"
              disabled={joining || !inviteInput.trim()}
              className="bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center justify-center gap-1.5 shrink-0"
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
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between space-y-5 shadow-2xs"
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
                  className="w-full bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition"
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
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Assessment</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Score</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentAttempts.map((att) => {
                    const pct =
                      att.total_q > 0 ? Math.round((att.score / att.total_q) * 100) : 0;
                    return (
                      <tr key={att.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-bold text-slate-900">{att.quiz_title}</td>
                        <td className="py-3.5 px-4">
                          {att.status === "completed" ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <Clock className="w-3.5 h-3.5" /> In Progress (Q{att.current_q}/
                              {att.total_q})
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-bold tabular-nums">
                          {att.status === "completed" ? `${att.score}/${att.total_q} (${pct}%)` : "—"}
                        </td>
                        <td className="py-3.5 px-4 text-slate-400">
                          {new Date(att.started_at).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <Link
                            href={`/quiz/${att.quiz_id}`}
                            className="text-blue-950 font-semibold hover:underline"
                          >
                            {att.status === "completed" ? "View Result" : "Open Quiz"}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
