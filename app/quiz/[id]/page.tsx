"use client";

import { Suspense, useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase, UserProfile, QuizRecord, GradedAnswer, AttemptRecord } from "@/lib/supabase";
import {
  startStudentAttemptAction,
  submitStudentAttemptAction,
  SanitizedQuestion,
} from "@/app/actions";
import {
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
  GraduationCap,
  RotateCcw,
} from "lucide-react";

function StudentExamPortalInner() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const isRetakeQuery = searchParams.get("retake") === "1";
  const router = useRouter();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [quiz, setQuiz] = useState<QuizRecord | null>(null);
  const [notFound, setNotFound] = useState(false);

  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<SanitizedQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [tabWarning, setTabWarning] = useState(false);
  const [startError, setStartError] = useState("");
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [finished, setFinished] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [totalAnsweredQuestions, setTotalAnsweredQuestions] = useState(0);
  const [gradedList, setGradedList] = useState<GradedAnswer[]>([]);

  const answersRef = useRef<Record<number, string>>({});
  const tabSwitchesRef = useRef(0);
  const submittedRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    async function initPortal() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        router.replace("/");
        return;
      }

      const [{ data: profData }, { data: quizData, error: quizErr }] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", session.user.id).single(),
        supabase
          .from("quizzes")
          .select("id, title, course_code, is_active, settings, created_at")
          .eq("id", id)
          .single(),
      ]);

      if (!profData) {
        router.replace("/");
        return;
      }
      setProfile(profData as UserProfile);

      if (quizErr || !quizData) {
        setNotFound(true);
        return;
      }
      const loadedQuiz = { ...quizData, questions: [] } as unknown as QuizRecord;
      setQuiz(loadedQuiz);

      const { data: existingAttempts } = await supabase
        .from("attempts")
        .select("*")
        .eq("quiz_id", id)
        .eq("user_id", session.user.id)
        .eq("status", "completed")
        .order("submitted_at", { ascending: false });

      if (existingAttempts && existingAttempts.length > 0) {
        const allowRetakes = Boolean(loadedQuiz.settings.allowRetakes);
        if (!allowRetakes || !isRetakeQuery) {
          const latest = existingAttempts[0] as AttemptRecord;
          setFinalScore(latest.score);
          setTotalAnsweredQuestions(latest.total_q);
          setTabSwitches(latest.tab_switches);
          setGradedList(Array.isArray(latest.answers) ? latest.answers : []);
          setFinished(true);
        }
      }
    }

    if (id) initPortal();
  }, [id, router, isRetakeQuery]);

  const handleResetForRetake = () => {
    submittedRef.current = false;
    answersRef.current = {};
    tabSwitchesRef.current = 0;
    setAnswers({});
    setCurrentIndex(0);
    setSecondsLeft(null);
    setTabSwitches(0);
    setTabWarning(false);
    setAttemptId(null);
    setStartError("");
    setFinished(false);
  };

  const startQuiz = async () => {
    if (!quiz || !profile || starting) return;
    setStarting(true);
    setStartError("");
    submittedRef.current = false;

    const res = await startStudentAttemptAction({
      quizId: quiz.id,
      userId: profile.id,
      studentName: profile.full_name,
      rollNo: profile.roll_no || "N/A",
      university: profile.university || "N/A",
    });

    setStarting(false);

    if (!res.ok || !res.attemptId || !res.questions) {
      setStartError(res.error || "Unable to start assessment session.");
      return;
    }

    setActiveQuestions(res.questions);
    setTotalAnsweredQuestions(res.questions.length);
    setCurrentIndex(0);
    setAnswers({});
    setAttemptId(res.attemptId);
    if (quiz.settings.timerMinutes > 0) {
      setSecondsLeft(quiz.settings.timerMinutes * 60);
    }
  };

  const finishQuiz = useCallback(async () => {
    if (submittedRef.current || !attemptId || !profile) return;
    submittedRef.current = true;
    setSubmitting(true);

    const currentAnswers = answersRef.current;
    const responses = activeQuestions.map((q, idx) => ({
      qIndex: q.qIndex,
      chosen: currentAnswers[idx] || "",
    }));

    const res = await submitStudentAttemptAction({
      attemptId,
      userId: profile.id,
      tabSwitches: tabSwitchesRef.current,
      responses,
    });

    setSubmitting(false);

    if (res.ok) {
      setFinalScore(res.score ?? 0);
      setTotalAnsweredQuestions(res.totalQ ?? activeQuestions.length);
      setGradedList(res.gradedList ?? []);
      setFinished(true);
    } else {
      submittedRef.current = false;
      alert("Submission error: " + (res.error || "Please try again."));
    }
  }, [attemptId, profile, activeQuestions]);

  useEffect(() => {
    if (secondsLeft === null || finished || !attemptId) return;
    if (secondsLeft <= 0) {
      finishQuiz();
      return;
    }
    const timer = setInterval(() => setSecondsLeft((s) => (s !== null ? s - 1 : null)), 1000);
    return () => clearInterval(timer);
  }, [secondsLeft, finished, attemptId, finishQuiz]);

  useEffect(() => {
    if (!attemptId || finished || !quiz?.settings.trackTabSwitches) return;

    const handleVisibility = async () => {
      if (document.hidden) {
        const nextCount = tabSwitchesRef.current + 1;
        tabSwitchesRef.current = nextCount;
        setTabSwitches(nextCount);
        setTabWarning(true);
        await supabase.from("attempts").update({ tab_switches: nextCount }).eq("id", attemptId);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [attemptId, finished, quiz?.settings.trackTabSwitches]);

  const handleNext = useCallback(async () => {
    const nextIdx = currentIndex + 1;
    if (nextIdx >= activeQuestions.length) {
      await finishQuiz();
      return;
    }
    setCurrentIndex(nextIdx);
    if (attemptId) {
      await supabase.from("attempts").update({ current_q: nextIdx + 1 }).eq("id", attemptId);
    }
  }, [currentIndex, activeQuestions.length, attemptId, finishQuiz]);

  useEffect(() => {
    if (!attemptId || finished || !quiz?.settings.oneAtATime) return;
    const currentQ = activeQuestions[currentIndex];
    if (!currentQ) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      const map: Record<string, number> = { "1": 0, A: 0, "2": 1, B: 1, "3": 2, C: 2, "4": 3, D: 3 };
      if (map[key] !== undefined && currentQ.options[map[key]]) {
        setAnswers((prev) => ({ ...prev, [currentIndex]: currentQ.options[map[key]] }));
      } else if (e.key === "Enter" && answersRef.current[currentIndex]) {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [attemptId, finished, quiz?.settings.oneAtATime, activeQuestions, currentIndex, handleNext]);

  if (notFound) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800 flex items-center justify-center p-6">
        <div className="max-w-md text-center bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h1 className="text-xl font-bold">Assessment Not Found</h1>
          <p className="text-slate-500 text-sm">This quiz may have been removed by your instructor.</p>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Return to Student Dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (!quiz || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Preparing assessment environment...
      </div>
    );
  }

  // 1. SUBMITTED SCORE & ANSWER REVIEW VIEW
  if (finished) {
    const denom = totalAnsweredQuestions || 1;
    const pct = Math.round((finalScore / denom) * 100);
    return (
      <main className="min-h-screen bg-slate-50 text-slate-900 py-10 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5 shadow-xs">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{quiz.title} — Completed</h1>
              <p className="text-slate-500 text-xs mt-1">
                {profile.full_name} • {profile.roll_no} • {profile.university}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div>
                <div className="text-xs text-slate-500">Score</div>
                <div className="text-2xl font-bold text-blue-900 tabular-nums">
                  {finalScore}/{denom}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Percentage</div>
                <div className="text-2xl font-bold text-emerald-700 tabular-nums">{pct}%</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Tab Alerts</div>
                <div
                  className={`text-2xl font-bold tabular-nums ${
                    tabSwitches > 0 ? "text-amber-600" : "text-slate-700"
                  }`}
                >
                  {tabSwitches}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold px-5 py-2.5 rounded-xl transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to All Quizzes
              </Link>

              {quiz.settings.allowRetakes && quiz.is_active && (
                <button
                  onClick={handleResetForRetake}
                  className="inline-flex items-center gap-2 bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Retake Assessment
                </button>
              )}
            </div>
          </div>

          {quiz.settings.showReviewAfterSubmit && gradedList.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
                Graded Answer Key
              </h2>
              {gradedList.map((item, idx) => (
                <div
                  key={idx}
                  className={`bg-white border rounded-xl p-4 space-y-2 text-sm ${
                    item.isCorrect ? "border-emerald-200" : "border-rose-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold text-slate-900">
                      {idx + 1}. {item.question}
                    </p>
                    {item.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                  </div>
                  <div className="text-xs space-y-1">
                    <p className={item.isCorrect ? "text-emerald-700 font-medium" : "text-rose-700 font-medium"}>
                      Your Answer: {item.chosen || "Not answered"}
                    </p>
                    {!item.isCorrect && (
                      <p className="text-emerald-700 font-medium">Correct Answer: {item.correct}</p>
                    )}
                    {item.explanation && <p className="text-slate-500 pt-1">{item.explanation}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    );
  }

  // 2. PRE-EXAM BRIEFING SCREEN
  if (!attemptId) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 shadow-xs space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md">
              <GraduationCap className="w-3.5 h-3.5" /> {quiz.course_code || "Assessment Briefing"}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{quiz.title}</h1>
            <p className="text-slate-500 text-xs">
              {quiz.settings.questionCount} Questions •{" "}
              {quiz.settings.timerMinutes > 0 ? `${quiz.settings.timerMinutes} Minutes` : "Untimed"}
              {quiz.settings.trackTabSwitches ? " • Tab Focus Monitored" : ""}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Candidate Name</span>
              <span className="font-semibold text-slate-900">{profile.full_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Roll Number</span>
              <span className="font-mono font-semibold text-slate-900">{profile.roll_no}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">University</span>
              <span className="font-semibold text-slate-900">{profile.university}</span>
            </div>
          </div>

          {startError && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
              {startError}
            </div>
          )}

          <div className="flex gap-3">
            <Link
              href="/dashboard"
              className="px-4 py-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
            >
              Cancel
            </Link>
            <button
              onClick={startQuiz}
              disabled={!quiz.is_active || starting}
              className="flex-1 bg-blue-900 hover:bg-blue-800 disabled:opacity-40 text-white font-semibold py-3 rounded-xl text-sm transition"
            >
              {starting
                ? "Preparing Questions..."
                : quiz.is_active
                ? "Begin Assessment"
                : "Assessment Closed"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  const formatTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

  // 3. ALL-AT-ONCE MODE
  if (!quiz.settings.oneAtATime) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="sticky top-0 bg-white/95 backdrop-blur px-4 py-3.5 border border-slate-200 rounded-xl flex justify-between items-center z-10">
            <div>
              <h1 className="font-bold text-sm text-slate-900">{quiz.title}</h1>
              <p className="text-xs text-slate-500">
                {profile.full_name} ({profile.roll_no})
              </p>
            </div>
            {secondsLeft !== null && (
              <span className="flex items-center gap-1.5 text-amber-700 font-mono font-semibold text-sm tabular-nums">
                <Clock className="w-4 h-4" /> {formatTime(secondsLeft)}
              </span>
            )}
          </div>
          {activeQuestions.map((q, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <p className="font-semibold text-sm text-slate-900">
                {idx + 1}. {q.question}
              </p>
              <div className="space-y-2">
                {q.options.map((opt, oIdx) => (
                  <button
                    key={oIdx}
                    onClick={() => setAnswers((prev) => ({ ...prev, [idx]: opt }))}
                    className={`w-full text-left px-4 py-2.5 rounded-xl border text-sm transition ${
                      answers[idx] === opt
                        ? "bg-blue-50 border-blue-900 text-blue-950 font-medium"
                        : "bg-white border-slate-200 hover:border-slate-300 text-slate-700"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button
            onClick={finishQuiz}
            disabled={submitting}
            className="w-full bg-blue-900 hover:bg-blue-800 disabled:opacity-40 text-white font-semibold py-3.5 rounded-xl text-sm"
          >
            {submitting ? "Grading Assessment..." : "Submit Assessment"}
          </button>
        </div>
      </main>
    );
  }

  // 4. ONE QUESTION AT A TIME FOCUS PLAYER
  const currentQ = activeQuestions[currentIndex];
  const progressPct = ((currentIndex + 1) / activeQuestions.length) * 100;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-2xl space-y-5">
        {tabWarning && (
          <div className="flex items-center justify-between bg-amber-50 border border-amber-300 text-amber-900 text-xs px-4 py-2.5 rounded-xl">
            <span className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Tab switch logged ({tabSwitches}). Your instructor sees this on the live monitor.
            </span>
            <button onClick={() => setTabWarning(false)} className="underline ml-3 font-semibold">
              Dismiss
            </button>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500">
          <div>
            <span className="text-slate-900 font-semibold">{profile.full_name}</span> •{" "}
            <span className="font-mono">{profile.roll_no}</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="tabular-nums">
              Question <strong className="text-slate-900">{currentIndex + 1}</strong> of{" "}
              {activeQuestions.length}
            </span>
            {secondsLeft !== null && (
              <span
                className={`flex items-center gap-1.5 font-mono font-semibold tabular-nums px-2.5 py-1 rounded-lg bg-white border ${
                  secondsLeft < 60
                    ? "text-rose-700 border-rose-300"
                    : "text-amber-700 border-slate-200"
                }`}
              >
                <Clock className="w-3.5 h-3.5" /> {formatTime(secondsLeft)}
              </span>
            )}
          </div>
        </div>

        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-900 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs">
          <h2 className="text-lg sm:text-xl font-bold leading-relaxed text-slate-900">
            {currentQ.question}
          </h2>

          <div className="space-y-2.5">
            {currentQ.options.map((opt, idx) => {
              const selected = answers[currentIndex] === opt;
              const letter = String.fromCharCode(65 + idx);
              return (
                <button
                  key={idx}
                  onClick={() => setAnswers((prev) => ({ ...prev, [currentIndex]: opt }))}
                  className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm transition flex items-center gap-3.5 ${
                    selected
                      ? "bg-blue-50/80 border-blue-900 text-blue-950 font-semibold"
                      : "bg-white border-slate-200 hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold border shrink-0 transition ${
                      selected
                        ? "bg-blue-900 border-blue-900 text-white"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="hidden sm:inline text-[11px] text-slate-400">
              Press <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600">A–D</kbd> to select,{" "}
              <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600">Enter</kbd> to continue
            </span>
            <button
              onClick={handleNext}
              disabled={!answers[currentIndex] || submitting}
              className="w-full sm:w-auto sm:ml-auto bg-blue-900 hover:bg-blue-800 disabled:opacity-40 text-white font-semibold px-6 py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
            >
              {submitting
                ? "Submitting..."
                : currentIndex + 1 === activeQuestions.length
                ? "Submit Assessment"
                : "Next Question"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function StudentExamPortal() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Loading assessment...
        </div>
      }
    >
      <StudentExamPortalInner />
    </Suspense>
  );
}