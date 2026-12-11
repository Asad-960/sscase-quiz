"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, UserProfile, QuizRecord, AttemptRecord } from "@/lib/supabase";
import {
  BookOpen,
  Clock,
  CheckCircle2,
  ArrowRight,
  LogOut,
  FileText,
  Lock,
  RotateCcw,
} from "lucide-react";

export default function StudentDashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadPortal() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        router.replace("/");
        return;
      }

      const { data: profData } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", session.user.id)
        .single();

      if (!profData) {
        router.replace("/");
        return;
      }

      setProfile(profData as UserProfile);

      const [{ data: qData }, { data: aData }] = await Promise.all([
        supabase.from("quizzes").select("*").order("created_at", { ascending: false }),
        supabase
          .from("attempts")
          .select("*")
          .eq("user_id", session.user.id)
          .order("started_at", { ascending: false }),
      ]);

      if (qData) setQuizzes(qData as QuizRecord[]);
      if (aData) setAttempts(aData as AttemptRecord[]);
      setLoading(false);
    }

    loadPortal();
  }, [router]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading your courses and quizzes...
      </div>
    );
  }

  const completedAttempts = attempts.filter((a) => a.status === "completed");

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-900 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="font-bold text-slate-900 tracking-tight">  Quiz @ Case</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold text-slate-900">{profile.full_name}</div>
              <div className="text-[11px] text-slate-500 font-mono">
                {profile.roll_no} • {profile.university}
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300 bg-white px-3 py-2 rounded-lg flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">Student Portal</p>
            <h1 className="text-2xl font-bold text-slate-900 mt-0.5">Welcome, {profile.full_name}</h1>
            <p className="text-xs text-slate-500 mt-1">
              Roll No: <strong className="text-slate-700 font-mono">{profile.roll_no}</strong> •{" "}
              {profile.university}
            </p>
          </div>
          <div className="flex gap-6 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Available Quizzes</div>
              <div className="text-xl font-bold text-slate-900 tabular-nums">
                {quizzes.filter((q) => q.is_active).length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Completed</div>
              <div className="text-xl font-bold text-emerald-700 tabular-nums">
                {completedAttempts.length}
              </div>
            </div>
          </div>
        </div>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Available Assessments</h2>
            <span className="text-xs text-slate-500">{quizzes.length} total published</span>
          </div>

          {quizzes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-slate-500 text-sm">
              No quizzes have been published by your instructors yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {quizzes.map((quiz) => {
                const userQuizAttempts = attempts.filter((a) => a.quiz_id === quiz.id);
                const latestCompleted = userQuizAttempts.find((a) => a.status === "completed");
                const canRetake = Boolean(quiz.settings.allowRetakes);

                return (
                  <div
                    key={quiz.id}
                    className="bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-6 flex flex-col justify-between gap-5 transition"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        {quiz.course_code ? (
                          <span className="text-xs font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                            {quiz.course_code}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-slate-500">Course Assessment</span>
                        )}

                        {!quiz.is_active ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full">
                            <Lock className="w-3 h-3" /> Closed
                          </span>
                        ) : latestCompleted ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Score: {latestCompleted.score}/
                            {latestCompleted.total_q}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-blue-800 bg-blue-50 px-2.5 py-0.5 rounded-full">
                            Open
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-slate-900">{quiz.title}</h3>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 pt-1">
                        <span className="flex items-center gap-1">
                          <FileText className="w-3.5 h-3.5" /> {quiz.settings.questionCount} Questions
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />{" "}
                          {quiz.settings.timerMinutes > 0
                            ? `${quiz.settings.timerMinutes} Minutes`
                            : "Untimed"}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center gap-2.5">
                      {latestCompleted && !canRetake ? (
                        <Link
                          href={`/quiz/${quiz.id}`}
                          className="w-full text-center bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold py-2.5 px-4 rounded-xl text-xs transition"
                        >
                          View Submitted Score &amp; Review
                        </Link>
                      ) : !quiz.is_active ? (
                        <button
                          disabled
                          className="w-full bg-slate-100 text-slate-400 font-semibold py-2.5 px-4 rounded-xl text-xs cursor-not-allowed"
                        >
                          Assessment Closed by Instructor
                        </button>
                      ) : latestCompleted && canRetake ? (
                        <>
                          <Link
                            href={`/quiz/${quiz.id}`}
                            className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition"
                          >
                            Last Result
                          </Link>
                          <Link
                            href={`/quiz/${quiz.id}?retake=1`}
                            className="flex-1 bg-blue-900 hover:bg-blue-800 text-white font-semibold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Retake Assessment
                          </Link>
                        </>
                      ) : (
                        <Link
                          href={`/quiz/${quiz.id}`}
                          className="w-full bg-blue-900 hover:bg-blue-800 text-white font-semibold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
                        >
                          Start Assessment <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {completedAttempts.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900">Your Submission History</h2>
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">Quiz</th>
                      <th className="py-3 px-4">Score</th>
                      <th className="py-3 px-4">Percentage</th>
                      <th className="py-3 px-4">Submitted</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {completedAttempts.map((att) => {
                      const q = quizzes.find((item) => item.id === att.quiz_id);
                      const pct = att.total_q > 0 ? Math.round((att.score / att.total_q) * 100) : 0;
                      return (
                        <tr key={att.id} className="hover:bg-slate-50/80">
                          <td className="py-3.5 px-4 font-semibold text-slate-900">
                            {q ? q.title : "Assessment"}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 tabular-nums">
                            {att.score} / {att.total_q}
                          </td>
                          <td className="py-3.5 px-4 tabular-nums">
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                pct >= 50
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700"
                              }`}
                            >
                              {pct}%
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-500">
                            {att.submitted_at ? new Date(att.submitted_at).toLocaleString() : "-"}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <Link
                              href={`/quiz/${att.quiz_id}`}
                              className="text-blue-900 font-semibold hover:underline"
                            >
                              Details
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}