"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { AttemptRecord, QuizRecord, SubjectRecord, UserProfile } from "@/lib/types";
import { getStudentSubjectQuizzesAction } from "@/app/actions/student-subjects";
import { isAttemptExpired, isQuizAvailableNow } from "@/lib/quiz-engine";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  PlayCircle,
  RotateCcw,
} from "lucide-react";

function StudentSubjectQuizzesInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subject, setSubject] = useState<SubjectRecord | null>(null);
  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    async function init() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        router.replace("/");
        return;
      }

      const res = await getStudentSubjectQuizzesAction(session.access_token, id);
      if (!res.ok || !res.subject) {
        router.replace("/dashboard");
        return;
      }

      setProfile(res.profile || null);
      setSubject(res.subject);
      setQuizzes(res.quizzes || []);
      setAttempts(res.attempts || []);
      setLoading(false);
    }

    if (id) init();
  }, [id, router]);

  if (loading || !subject) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Subject Assessments...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 min-h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 px-3 py-1.5 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> My Subjects
            </Link>
            <div className="h-4 w-px bg-slate-200" />
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-950" />
              <span className="font-bold text-sm text-slate-900">Quiz @ Case</span>
            </div>
          </div>

          {profile && (
            <div className="hidden text-right text-xs text-slate-500 sm:block">
              {profile.full_name} ({profile.roll_no})
            </div>
          )}
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-5 sm:py-8 sm:space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-1.5 [overflow-wrap:anywhere]">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-xs text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
              {subject.course_code || "SUBJECT"}
            </span>
            {subject.section && (
              <span className="text-xs text-slate-500 font-medium">{subject.section}</span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{subject.title}</h1>
          <p className="text-xs text-slate-500">Instructor: {subject.teacher_name}</p>
        </div>

        {quizzes.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-slate-500">
            No quizzes have been published in this subject yet.
          </div>
        ) : (
          <div className="space-y-4">
            {quizzes.map((qz) => {
              const quizAttempts = attempts.filter((a) => a.quiz_id === qz.id);
              const inProgress = quizAttempts.find((a) => a.status === "in_progress");
              const completed = quizAttempts.filter((a) => a.status === "completed");
              const latestCompleted = completed[0];
              const avail = isQuizAvailableNow(qz, now);

              const hasValidResume =
                Boolean(inProgress) &&
                qz.settings.allowResume !== false &&
                !isAttemptExpired(inProgress?.expires_at, now);

              return (
                <div
                  key={qz.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-bold text-base text-slate-900 [overflow-wrap:anywhere]">{qz.title}</h2>
                      {hasValidResume && (
                        <span className="text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full">
                          In Progress • Q{inProgress?.current_q}/{inProgress?.total_q}
                        </span>
                      )}
                      {!hasValidResume && latestCompleted && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3" /> Score: {latestCompleted.score}/
                          {latestCompleted.total_q}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-500">
                      {qz.settings.questionCount} Questions •{" "}
                      {qz.settings.timerMinutes > 0
                        ? `${qz.settings.timerMinutes} Minutes`
                        : "Untimed"}
                      {qz.settings.allowResume !== false ? " • Resumable" : ""}
                      {qz.settings.allowRetakes ? " • Retakes Allowed" : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasValidResume && avail.available ? (
                      <Link
                        href={`/quiz/${qz.id}`}
                        className="bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold min-h-11 flex-1 justify-center px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5 sm:flex-none"
                      >
                        <PlayCircle className="w-4 h-4" /> Resume Exam
                      </Link>
                    ) : latestCompleted ? (
                      <>
                        <Link
                          href={`/quiz/${qz.id}`}
                          className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex min-h-11 flex-1 items-center justify-center px-4 py-2.5 rounded-xl sm:flex-none"
                        >
                          View Result
                        </Link>
                        {qz.settings.allowRetakes && avail.available && (
                          <Link
                            href={`/quiz/${qz.id}?retake=1`}
                            className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 flex-1 justify-center px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5 sm:flex-none"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Retake
                          </Link>
                        )}
                      </>
                    ) : avail.available ? (
                      <Link
                        href={`/quiz/${qz.id}`}
                        className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 flex-1 justify-center px-5 py-2.5 rounded-xl inline-flex items-center gap-1.5 sm:flex-none"
                      >
                        Start Assessment <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-3.5 py-2 rounded-xl">
                        <Clock className="w-3.5 h-3.5" /> {avail.reason || "Closed"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

export default function StudentSubjectQuizzesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Loading Subject Assessments...
        </div>
      }
    >
      <StudentSubjectQuizzesInner />
    </Suspense>
  );
}
