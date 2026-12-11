"use client";
import { Suspense } from "react";
import { useEffect, useState, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import { supabase, QuizRecord, QuestionItem, GradedAnswer } from "@/lib/supabase";
import {
  Clock,
  CheckCircle,
  XCircle,
  ArrowRight,
  User,
  Hash,
  Building2,
  AlertTriangle,
  GraduationCap,
} from "lucide-react";

const instantMode = false;

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function StudentExamPortalInner() {
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<QuizRecord | null>(null);
  const [notFound, setNotFound] = useState(false);

  // Mandatory Student Identity Fields
  const [studentName, setStudentName] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [university, setUniversity] = useState("");
  const [formError, setFormError] = useState("");

  // Active Attempt State
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<QuestionItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [tabWarning, setTabWarning] = useState(false);

  // Submission & Review State
  const [finished, setFinished] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [gradedList, setGradedList] = useState<GradedAnswer[]>([]);

  // Refs to prevent stale closures in timers/event listeners
  const answersRef = useRef<Record<number, string>>({});
  const tabSwitchesRef = useRef(0);
  const submittedRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    async function loadQuiz() {
      const { data, error } = await supabase.from("quizzes").select("*").eq("id", id).single();
      if (error || !data) {
        setNotFound(true);
        return;
      }
      setQuiz(data as QuizRecord);
    }
    if (id) loadQuiz();
  }, [id]);

  const startQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quiz) return;

    if (!studentName.trim() || !rollNo.trim() || !university.trim()) {
      setFormError("Full Name, Roll Number, and University are all required to begin.");
      return;
    }
    setFormError("");

    let pool = [...quiz.questions];
    if (quiz.settings.shuffleQuestions) pool = shuffleArray(pool);
    pool = pool.slice(0, quiz.settings.questionCount);

    if (quiz.settings.shuffleOptions) {
      pool = pool.map((q) => ({ ...q, options: shuffleArray(q.options) }));
    }

    const { data, error } = await supabase
      .from("attempts")
      .insert({
        quiz_id: quiz.id,
        student_name: studentName.trim(),
        roll_no: rollNo.trim(),
        university: university.trim(),
        status: "in_progress",
        current_q: 1,
        total_q: pool.length,
        tab_switches: 0,
        expires_at: quiz.expires_at,
      })
      .select("id")
      .single();

    if (error || !data) {
      setFormError("Unable to start session: " + error?.message);
      return;
    }

    setActiveQuestions(pool);
    setAttemptId(data.id);
    if (quiz.settings.timerMinutes > 0) {
      setSecondsLeft(quiz.settings.timerMinutes * 60);
    }
  };

  const finishQuiz = useCallback(async () => {
    if (submittedRef.current || !attemptId) return;
    submittedRef.current = true;

    let score = 0;
    const currentAnswers = answersRef.current;
    const detailed: GradedAnswer[] = activeQuestions.map((q, idx) => {
      const chosen = currentAnswers[idx] || "";
      const isCorrect = chosen === q.correctAnswer;
      if (isCorrect) score++;
      return {
        question: q.question,
        chosen,
        correct: q.correctAnswer,
        isCorrect,
        explanation: q.explanation,
      };
    });

    setFinalScore(score);
    setGradedList(detailed);
    setFinished(true);

    await supabase
      .from("attempts")
      .update({
        status: "completed",
        current_q: activeQuestions.length,
        score,
        tab_switches: tabSwitchesRef.current,
        answers: detailed,
        submitted_at: new Date().toISOString(),
      })
      .eq("id", attemptId);
  }, [attemptId, activeQuestions]);

  // Countdown Timer (smooth, unaffected by option clicks)
  useEffect(() => {
    if (secondsLeft === null || finished || !attemptId) return;
    if (secondsLeft <= 0) {
      finishQuiz();
      return;
    }
    const timer = setInterval(() => setSecondsLeft((s) => (s !== null ? s - 1 : null)), 1000);
    return () => clearInterval(timer);
  }, [secondsLeft, finished, attemptId, finishQuiz]);

  // Anti-Cheat Tab Switch Listener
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

  // Keyboard shortcuts (1-4 or A-D to select, Enter to advance)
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
      <div className="min-h-screen bg-zinc-950 text-zinc-200 flex items-center justify-center p-6">
        <div className="max-w-md text-center bg-zinc-900/70 border border-zinc-800 rounded-2xl p-8 space-y-2">
          <h1 className="text-xl font-bold">Assessment Unavailable</h1>
          <p className="text-zinc-400 text-sm">
            This quiz link is invalid or has expired after its 5-day retention window.
          </p>
        </div>
      </div>
    );
  }

  if (!quiz) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
        Loading assessment...
      </div>
    );
  }

  // 1. MANDATORY STUDENT REGISTRATION GATE
  if (!attemptId) {
    const canStart = studentName.trim().length > 0 && rollNo.trim().length > 0 && university.trim().length > 0;
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/25 via-zinc-950 to-zinc-950 pointer-events-none" />

        <form
          onSubmit={startQuiz}
          className="relative max-w-md w-full bg-zinc-900/80 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-7 shadow-2xl space-y-6"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-2.5 py-1 rounded-full">
              <GraduationCap className="w-3.5 h-3.5" /> Candidate Verification
            </div>
            <h1 className="text-2xl font-bold tracking-tight">{quiz.title}</h1>
            <p className="text-zinc-400 text-xs">
              {quiz.settings.questionCount} Questions •{" "}
              {quiz.settings.timerMinutes > 0 ? `${quiz.settings.timerMinutes} Minutes Timed` : "Untimed"}
              {quiz.settings.trackTabSwitches ? " • Tab Monitoring Active" : ""}
            </p>
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                Full Name <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
                <input
                  required
                  placeholder="e.g. Asad Ullah Afzaal"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                Roll Number / Registration ID <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Hash className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
                <input
                  required
                  placeholder="e.g. 231-BSCS-042"
                  value={rollNo}
                  onChange={(e) => setRollNo(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                University / Institution <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
                <input
                  required
                  placeholder="e.g. Sir Syed CASE Institute of Technology"
                  value={university}
                  onChange={(e) => setUniversity(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
          </div>

          {formError && <p className="text-xs text-rose-400">{formError}</p>}

          <button
            type="submit"
            disabled={!canStart}
            className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition shadow-lg shadow-indigo-600/20"
          >
            Start Assessment
          </button>
        </form>
      </main>
    );
  }

  // 2. FINAL SCORE & OPTIONAL ANSWER REVIEW
  if (finished) {
    const pct = Math.round((finalScore / activeQuestions.length) * 100);
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 py-10 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-8 text-center space-y-4 shadow-xl">
            <CheckCircle className="w-12 h-12 text-emerald-400 mx-auto" />
            <div>
              <h1 className="text-2xl font-bold">Assessment Submitted</h1>
              <p className="text-zinc-400 text-sm mt-1">
                {studentName} • {rollNo} • {university}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 bg-zinc-950 border border-zinc-800/90 rounded-xl p-4">
              <div>
                <div className="text-xs text-zinc-500">Score</div>
                <div className="text-2xl font-extrabold text-indigo-400 tabular-nums">
                  {finalScore}/{activeQuestions.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Accuracy</div>
                <div className="text-2xl font-extrabold text-emerald-400 tabular-nums">{pct}%</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Tab Alerts</div>
                <div className={`text-2xl font-extrabold tabular-nums ${tabSwitches > 0 ? "text-amber-400" : "text-zinc-300"}`}>
                  {tabSwitches}
                </div>
              </div>
            </div>
          </div>

          {quiz.settings.showReviewAfterSubmit && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider px-1">
                Answer Key Breakdown
              </h2>
              {gradedList.map((item, idx) => (
                <div
                  key={idx}
                  className={`bg-zinc-900/70 border rounded-xl p-4 space-y-2 text-sm ${
                    item.isCorrect ? "border-emerald-800/50" : "border-rose-800/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium text-zinc-200">
                      {idx + 1}. {item.question}
                    </p>
                    {item.isCorrect ? (
                      <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                  </div>
                  <div className="text-xs space-y-1">
                    <p className={item.isCorrect ? "text-emerald-400" : "text-rose-400"}>
                      Your Answer: {item.chosen || "Not answered"}
                    </p>
                    {!item.isCorrect && <p className="text-emerald-400">Correct Answer: {item.correct}</p>}
                    {item.explanation && <p className="text-zinc-400 pt-1 italic">{item.explanation}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    );
  }

  const formatTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

  // 3. ALL-AT-ONCE FALLBACK MODE
  if (!quiz.settings.oneAtATime) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 py-8 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="sticky top-0 bg-zinc-950/95 backdrop-blur py-3.5 border-b border-zinc-800 flex justify-between items-center z-10">
            <div>
              <h1 className="font-bold text-sm">{quiz.title}</h1>
              <p className="text-xs text-zinc-500">{studentName} ({rollNo})</p>
            </div>
            {secondsLeft !== null && (
              <span className="flex items-center gap-1.5 text-amber-400 font-mono text-sm tabular-nums">
                <Clock className="w-4 h-4" /> {formatTime(secondsLeft)}
              </span>
            )}
          </div>
          {activeQuestions.map((q, idx) => (
            <div key={idx} className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-5 space-y-3">
              <p className="font-medium text-sm">
                {idx + 1}. {q.question}
              </p>
              <div className="space-y-2">
                {q.options.map((opt, oIdx) => (
                  <button
                    key={oIdx}
                    onClick={() => setAnswers((prev) => ({ ...prev, [idx]: opt }))}
                    className={`w-full text-left px-4 py-2.5 rounded-xl border text-sm transition ${
                      answers[idx] === opt
                        ? "bg-indigo-600/20 border-indigo-500 text-white"
                        : "bg-zinc-950 border-zinc-800 hover:border-zinc-700 text-zinc-300"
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
            className="w-full bg-emerald-600 hover:bg-emerald-500 font-semibold py-3.5 rounded-xl"
          >
            Submit Assessment
          </button>
        </div>
      </main>
    );
  }

  // 4. DEFAULT: ONE QUESTION AT A TIME FOCUS PLAYER
  const currentQ = activeQuestions[currentIndex];
  const progressPct = ((currentIndex + 1) / activeQuestions.length) * 100;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-center items-center p-4 relative">
      <div className="w-full max-w-2xl space-y-5">
        {tabWarning && (
          <div className="flex items-center justify-between bg-amber-950/50 border border-amber-700/70 text-amber-200 text-xs px-4 py-2.5 rounded-xl">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              Tab switch recorded ({tabSwitches}). Your instructor can see this on the live dashboard.
            </span>
            <button onClick={() => setTabWarning(false)} className="underline ml-3">
              Dismiss
            </button>
          </div>
        )}

        {/* Top Bar */}
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <div>
            <span className="text-zinc-200 font-semibold">{studentName}</span> • {rollNo}
          </div>
          <div className="flex items-center gap-4">
            <span className="tabular-nums">
              Question <strong className="text-white">{currentIndex + 1}</strong> / {activeQuestions.length}
            </span>
            {secondsLeft !== null && (
              <span
                className={`flex items-center gap-1.5 font-mono font-semibold tabular-nums px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 ${
                  secondsLeft < 60 ? "text-rose-400 border-rose-800/60" : "text-amber-400"
                }`}
              >
                <Clock className="w-3.5 h-3.5" /> {formatTime(secondsLeft)}
              </span>
            )}
          </div>
        </div>

        {/* Smooth Progress Track */}
        <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Question Card */}
        <div className="bg-zinc-900/80 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <h2 className="text-lg sm:text-xl font-semibold leading-relaxed text-zinc-100">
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
                      ? "bg-indigo-600/20 border-indigo-500 text-white font-medium shadow-sm"
                      : "bg-zinc-950/70 border-zinc-800 hover:border-zinc-700 text-zinc-300"
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-semibold border shrink-0 transition ${
                      selected
                        ? "bg-indigo-600 border-indigo-400 text-white"
                        : "bg-zinc-900 border-zinc-700 text-zinc-400"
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
            <span className="hidden sm:inline text-[11px] text-zinc-500">
              Shortcut: Press <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded text-zinc-300">A–D</kbd> to select,{" "}
              <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded text-zinc-300">Enter</kbd> for next
            </span>
            <button
              onClick={handleNext}
              disabled={!answers[currentIndex]}
              className="w-full sm:w-auto sm:ml-auto bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold px-6 py-3 rounded-xl flex items-center justify-center gap-2 transition shadow-lg shadow-indigo-600/20"
            >
              {currentIndex + 1 === activeQuestions.length ? "Submit Assessment" : "Next Question"}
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
    <Suspense fallback={<div>Loading...</div>}>
      <StudentExamPortalInner />
    </Suspense>
  );
}