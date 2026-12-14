"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { GradedAnswer, QuizRecord, SanitizedQuestion, UserProfile } from "@/lib/types";
import {
  autosaveAttemptProgressAction,
  getQuestionExplanationAction,
  getStudentExamOverviewAction,
  startOrResumeAttemptAction,
  submitStudentAttemptAction,
} from "@/app/actions/exam";
import { isQuizAvailableNow } from "@/lib/quiz-engine";
import { CanvasQuestionText, SecureExamShield } from "@/components/SecureExamShield";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  Lightbulb,
  PanelRightClose,
  PlayCircle,
  RotateCcw,
  XCircle,
} from "lucide-react";

function StudentExamPortalInner() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const isRetakeQuery = searchParams.get("retake") === "1";
  const router = useRouter();

  const [accessToken, setAccessToken] = useState("");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [quiz, setQuiz] = useState<QuizRecord | null>(null);
  const [accessError, setAccessError] = useState("");

  const [resumableMeta, setResumableMeta] = useState<{
    id: string;
    currentQ: number;
    totalQ: number;
    secondsLeft: number | null;
    canResume: boolean;
  } | null>(null);

  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<SanitizedQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "offline">("saved");
  const [deadline, setDeadline] = useState<number | null>(null);
  const [startError, setStartError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showUnansweredConfirm, setShowUnansweredConfirm] = useState(false);

  // Split-panel Explanation state (stays hidden until student clicks to open)
  const [explanationOpen, setExplanationOpen] = useState<Record<number, boolean>>({});
  const [explanationCache, setExplanationCache] = useState<Record<number, string>>({});
  const [loadingExplanation, setLoadingExplanation] = useState<Record<number, boolean>>({});

  const [finished, setFinished] = useState(false);
  const [finalScore, setFinalScore] = useState(0);
  const [totalAnsweredQuestions, setTotalAnsweredQuestions] = useState(0);
  const [gradedList, setGradedList] = useState<GradedAnswer[]>([]);

  const answersRef = useRef<Record<number, string>>({});
  const currentIndexRef = useRef(0);
  const tabSwitchesRef = useRef(0);
  const submittedRef = useRef(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<{ displayAnswers: Record<number, string>; currentQ: number; tabSwitches: number } | null>(null);
  const savingRef = useRef(false);
  const nextAutoSubmit = useRef(0);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    async function initPortal() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        router.replace(`/?next=${encodeURIComponent(`/quiz/${id}`)}`);
        return;
      }

      setAccessToken(session.access_token);
      const res = await getStudentExamOverviewAction(session.access_token, id);

      if (!res.ok || !res.quiz || !res.profile) {
        setAccessError(res.error || "Assessment unavailable.");
        return;
      }

      setProfile(res.profile);
      setQuiz(res.quiz);
      setResumableMeta(res.resumableAttempt || null);

      if (!res.resumableAttempt && res.latestCompleted) {
        const allowRetakes = Boolean(res.quiz.settings.allowRetakes);
        if (!allowRetakes || !isRetakeQuery) {
          setFinalScore(res.latestCompleted.score);
          setTotalAnsweredQuestions(res.latestCompleted.totalQ);
          setGradedList(res.latestCompleted.gradedList || []);
          setFinished(true);
        }
      }
    }

    if (id) void initPortal().catch(() => setAccessError("Unable to load this assessment. Refresh to try again."));
  }, [id, router, isRetakeQuery]);

  const flushAutosave = useCallback(async () => {
    const draft = pendingSave.current;
    if (!attemptId || !draft || submittedRef.current || savingRef.current) return;
    savingRef.current = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Session unavailable");
      const result = await autosaveAttemptProgressAction(session.access_token, { attemptId, ...draft });
      if (result.closed) {
        pendingSave.current = null;
        setDeadline(performance.now());
      } else if (result.ok && pendingSave.current === draft) {
        pendingSave.current = null;
        try { sessionStorage.removeItem(`quiz-draft:${attemptId}`); } catch { /* Storage is optional. */ }
        setSaveStatus("saved");
      } else if (!result.ok) {
        setSaveStatus("offline");
      }
    } catch {
      setSaveStatus("offline");
    } finally {
      savingRef.current = false;
    }
  }, [attemptId]);

  const scheduleAutosave = useCallback(
    (nextAnswers: Record<number, string>, nextIdx: number, nextTabs: number) => {
      if (!attemptId || submittedRef.current) return;
      const draft = { displayAnswers: nextAnswers, currentQ: nextIdx + 1, tabSwitches: nextTabs };
      pendingSave.current = draft;
      setSaveStatus("saving");
      if (quiz?.settings.allowResume !== false) {
        try { sessionStorage.setItem(`quiz-draft:${attemptId}`, JSON.stringify(draft)); } catch { /* Storage is optional. */ }
      }
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = setTimeout(() => void flushAutosave(), 250);
    },
    [attemptId, flushAutosave, quiz?.settings.allowResume]
  );

  useEffect(() => {
    if (!attemptId || finished) return;
    const refresh = () => void flushAutosave();
    const retry = setInterval(refresh, 2500);
    window.addEventListener("online", refresh);
    window.addEventListener("pagehide", refresh);
    return () => {
      clearInterval(retry);
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pagehide", refresh);
    };
  }, [attemptId, finished, flushAutosave]);

  // Silent background integrity counter (never shown to student during the exam)
  const handleSilentViolation = useCallback(() => {
    if (!attemptId || finished || !quiz?.settings.trackTabSwitches || submittedRef.current) return;
    const nextCount = tabSwitchesRef.current + 1;
    tabSwitchesRef.current = nextCount;
    scheduleAutosave(answersRef.current, currentIndexRef.current, nextCount);
  }, [attemptId, finished, quiz?.settings.trackTabSwitches, scheduleAutosave]);

  const handleSelectOption = useCallback(
    (qDisplayIdx: number, optText: string) => {
      if (submittedRef.current || (deadline !== null && performance.now() >= deadline)) return;
      const updated = { ...answersRef.current, [qDisplayIdx]: optText };
      answersRef.current = updated;
      setAnswers(updated);
      scheduleAutosave(updated, currentIndexRef.current, tabSwitchesRef.current);
    },
    [deadline, scheduleAutosave]
  );

  const handleResetForRetake = () => {
    submittedRef.current = false;
    answersRef.current = {};
    tabSwitchesRef.current = 0;
    setAnswers({});
    setCurrentIndex(0);
    setSecondsLeft(null);
    setDeadline(null);
    nextAutoSubmit.current = 0;
    pendingSave.current = null;
    setSaveStatus("saved");
    setExplanationOpen({});
    setExplanationCache({});
    setLoadingExplanation({});
    setAttemptId(null);
    setResumableMeta(null);
    setStartError("");
    setSubmitError("");
    setFinished(false);
  };

  const handleToggleQuestionExplanation = async (displayIdx: number, canonicalQIndex: number) => {
    if (!attemptId || !accessToken) return;

    const currentlyOpen = Boolean(explanationOpen[displayIdx]);
    if (currentlyOpen) {
      setExplanationOpen((prev) => ({ ...prev, [displayIdx]: false }));
      return;
    }

    setExplanationOpen((prev) => ({ ...prev, [displayIdx]: true }));
    if (explanationCache[canonicalQIndex] !== undefined) return;

    setLoadingExplanation((prev) => ({ ...prev, [canonicalQIndex]: true }));
    const res = await (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        return await getQuestionExplanationAction(session?.access_token || "", { attemptId, qIndex: canonicalQIndex });
      } catch {
        return { ok: false, error: "Connection lost. Close and reopen the explanation to retry." } as const;
      }
    })();
    setLoadingExplanation((prev) => ({ ...prev, [canonicalQIndex]: false }));

    if (res.ok && "explanation" in res && res.explanation) {
      setExplanationCache((prev) => ({ ...prev, [canonicalQIndex]: res.explanation! }));
    } else {
      setExplanationOpen((prev) => ({ ...prev, [displayIdx]: false }));
      setSubmitError(res.error || "Explanation unavailable. Try opening it again.");
    }
  };

  const startOrResumeQuiz = async () => {
    if (!quiz || !accessToken || starting) return;
    setStarting(true);
    setStartError("");
    setSubmitError("");
    submittedRef.current = false;

    const requestedFullscreen = Boolean(quiz.settings.fullscreenBlurShield);
    const res = await (async () => {
      if (requestedFullscreen && !document.fullscreenElement) {
        try {
          await document.documentElement.requestFullscreen();
        } catch {
          return { ok: false, error: "Allow fullscreen or open the exam in a browser with fullscreen support." } as const;
        }
      }
      try {
        const { data: { session } } = await supabase.auth.getSession();
        return await startOrResumeAttemptAction(session?.access_token || "", quiz.id);
      } catch {
        return { ok: false, error: "Connection lost. Try opening the assessment again." } as const;
      }
    })();
    setStarting(false);

    if (!res.ok || !("attemptId" in res) || !res.attemptId || !res.questions) {
      if (requestedFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setStartError(res.error || "Unable to start assessment session.");
      return;
    }

    let restored = res.restoredAnswers || {};
    let restoredIdx = res.currentIndex ?? 0;
    let restoredTabs = res.tabSwitches ?? 0;
    if (res.mode === "resumed" && quiz.settings.allowResume !== false) {
      try {
        const rawDraft = sessionStorage.getItem(`quiz-draft:${res.attemptId}`);
        if (rawDraft) {
          const draft = JSON.parse(rawDraft) as NonNullable<typeof pendingSave.current>;
          restored = draft.displayAnswers;
          restoredIdx = Math.max(0, Math.min(res.questions.length - 1, draft.currentQ - 1));
          restoredTabs = Math.max(restoredTabs, draft.tabSwitches);
          pendingSave.current = { displayAnswers: restored, currentQ: restoredIdx + 1, tabSwitches: restoredTabs };
          setSaveStatus("saving");
        }
      } catch { /* Fall back to the server's saved progress. */ }
    }

    answersRef.current = restored;
    currentIndexRef.current = restoredIdx;
    tabSwitchesRef.current = restoredTabs;

    setActiveQuestions(res.questions);
    setTotalAnsweredQuestions(res.questions.length);
    setCurrentIndex(restoredIdx);
    setAnswers(restored);
    setExplanationOpen({});
    setExplanationCache({});
    setAttemptId(res.attemptId);
    setSecondsLeft(res.secondsLeft ?? null);
    setDeadline(res.secondsLeft == null ? null : performance.now() + res.secondsLeft * 1000);
  };

  const executeFinalSubmit = useCallback(async () => {
    if (submittedRef.current || !attemptId || !accessToken) return;
    submittedRef.current = true;
    setShowUnansweredConfirm(false);
    setSubmitError("");
    setSubmitting(true);

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    const res = await (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        return await submitStudentAttemptAction(session?.access_token || "", {
          attemptId,
          displayAnswers: answersRef.current,
          tabSwitches: tabSwitchesRef.current,
        });
      } catch {
        return { ok: false, error: "Submission could not be confirmed. Reconnect and try again." } as const;
      }
    })();

    setSubmitting(false);

    if (res.ok && "score" in res) {
      pendingSave.current = null;
      try { sessionStorage.removeItem(`quiz-draft:${attemptId}`); } catch { /* Storage is optional. */ }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setFinalScore(res.score ?? 0);
      setTotalAnsweredQuestions(res.totalQ ?? activeQuestions.length);
      setGradedList(res.gradedList ?? []);
      setFinished(true);
    } else {
      submittedRef.current = false;
      setSubmitError(res.error || "Submission failed. Please check your connection and try again.");
    }
  }, [attemptId, accessToken, activeQuestions.length]);

  const finishSavedAttempt = async () => {
    if (!resumableMeta || starting) return;
    if (!window.confirm("Submit your saved answers and finish the previous attempt?")) return;
    setStarting(true);
    setStartError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await submitStudentAttemptAction(session?.access_token || "", {
        attemptId: resumableMeta.id,
        displayAnswers: {},
        tabSwitches: 0,
        useSavedResponses: true,
      });
      if (!result.ok) {
        setStartError(result.error || "Unable to finish your previous attempt.");
        return;
      }
      try { sessionStorage.removeItem(`quiz-draft:${resumableMeta.id}`); } catch { /* Storage is optional. */ }
      setResumableMeta(null);
      setFinalScore(result.score ?? 0);
      setTotalAnsweredQuestions(result.totalQ ?? resumableMeta.totalQ);
      setGradedList(result.gradedList ?? []);
      setFinished(true);
    } catch {
      setStartError("Submission could not be confirmed. Reconnect and try again.");
    } finally {
      setStarting(false);
    }
  };

  const requestSubmitWithCheck = useCallback(() => {
    if (deadline !== null && performance.now() >= deadline) {
      void executeFinalSubmit();
      return;
    }
    const unanswered = activeQuestions.filter((_, idx) => !answersRef.current[idx]).length;
    if (unanswered > 0) {
      setShowUnansweredConfirm(true);
      return;
    }
    executeFinalSubmit();
  }, [activeQuestions, deadline, executeFinalSubmit]);

  useEffect(() => {
    if (deadline === null || finished || !attemptId) return;
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      setSecondsLeft(remaining);
      const now = performance.now();
      if (remaining === 0 && now >= nextAutoSubmit.current) {
        nextAutoSubmit.current = now + 3000;
        void executeFinalSubmit();
      }
    };
    const timer = setInterval(updateTimer, 250);
    document.addEventListener("visibilitychange", updateTimer);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", updateTimer);
    };
  }, [deadline, finished, attemptId, executeFinalSubmit]);

  const goToQuestionIndex = useCallback(
    (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= activeQuestions.length) return;
      setCurrentIndex(nextIdx);
      currentIndexRef.current = nextIdx;
      scheduleAutosave(answersRef.current, nextIdx, tabSwitchesRef.current);
      if (window.matchMedia("(width < 640px)").matches) window.scrollTo(0, 0);
    },
    [activeQuestions.length, scheduleAutosave]
  );

  const handleNext = useCallback(() => {
    const nextIdx = currentIndex + 1;
    if (nextIdx >= activeQuestions.length) {
      requestSubmitWithCheck();
      return;
    }
    goToQuestionIndex(nextIdx);
  }, [currentIndex, activeQuestions.length, goToQuestionIndex, requestSubmitWithCheck]);

  useEffect(() => {
    if (!attemptId || finished || !quiz?.settings.oneAtATime) return;
    const currentQ = activeQuestions[currentIndex];
    if (!currentQ) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat ||
          showUnansweredConfirm || !document.hasFocus() ||
          (quiz.settings.fullscreenBlurShield && !document.fullscreenElement)) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const key = e.key.toUpperCase();
      const map: Record<string, number> = {
        "1": 0,
        A: 0,
        "2": 1,
        B: 1,
        "3": 2,
        C: 2,
        "4": 3,
        D: 3,
        "5": 4,
        E: 4,
        "6": 5,
        F: 5,
      };
      if (map[key] !== undefined && currentQ.options[map[key]]) {
        handleSelectOption(currentIndex, currentQ.options[map[key]]);
      } else if (e.key === "Enter" && !target?.closest("button, a") && answersRef.current[currentIndex]) {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    attemptId,
    finished,
    quiz,
    showUnansweredConfirm,
    activeQuestions,
    currentIndex,
    handleSelectOption,
    handleNext,
  ]);

  const subjectBackHref = quiz?.subject_id ? `/dashboard/subjects/${quiz.subject_id}` : "/dashboard";

  if (accessError) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800 flex items-center justify-center p-6">
        <div className="max-w-md text-center bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h1 className="text-xl font-bold">Assessment Unavailable</h1>
          <p className="text-slate-500 text-sm">{accessError}</p>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Return to My Subjects
          </Link>
        </div>
      </div>
    );
  }

  if (!quiz || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Preparing Quiz @ Case environment...
      </div>
    );
  }

  const formatTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

  // 1. COMPLETED SCORE & GRADED ANSWER KEY VIEW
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

            <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div>
                <div className="text-xs text-slate-500">Score</div>
                <div className="text-2xl font-bold text-blue-950 tabular-nums">
                  {finalScore}/{denom}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Percentage</div>
                <div className="text-2xl font-bold text-emerald-700 tabular-nums">{pct}%</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href={subjectBackHref}
                className="inline-flex items-center gap-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold px-5 py-2.5 rounded-xl transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Subject Quizzes
              </Link>

              {quiz.settings.allowRetakes && isQuizAvailableNow(quiz).available && (
                <button
                  onClick={handleResetForRetake}
                  className="inline-flex items-center gap-2 bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition"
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
                  <div className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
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
                    <p
                      className={
                        item.isCorrect
                          ? "text-emerald-700 font-medium"
                          : "text-rose-700 font-medium"
                      }
                    >
                      Your Answer: {item.chosen || "Not answered"}
                    </p>
                    {!item.isCorrect && (
                      <p className="text-emerald-700 font-medium">Correct Answer: {item.correct}</p>
                    )}
                    {item.explanation && (
                      <div className="mt-2 bg-amber-50/70 border border-amber-200/80 rounded-lg p-2.5 text-slate-700">
                        <span className="font-semibold text-amber-900">Explanation: </span>
                        {item.explanation}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    );
  }

  // 2. PRE-EXAM BRIEFING / RESUME SCREEN
  if (!attemptId) {
    const avail = isQuizAvailableNow(quiz);
    const finishSaved = Boolean(resumableMeta && (!resumableMeta.canResume || !avail.available));
    return (
      <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 shadow-xs space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md">
              <GraduationCap className="w-3.5 h-3.5" /> {quiz.course_code || "Quiz @ Case"}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{quiz.title}</h1>
            <p className="text-slate-500 text-xs">
              {quiz.settings.questionCount} Questions •{" "}
              {quiz.settings.timerMinutes > 0
                ? `${quiz.settings.timerMinutes} Minutes`
                : "Untimed"}
              {quiz.settings.allowResume !== false ? " • Auto-Save Resume" : ""}
            </p>
          </div>

          {resumableMeta && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1 text-xs text-amber-950">
              <div className="font-bold flex items-center gap-1.5">
                <PlayCircle className="w-4 h-4 text-amber-700" /> Active Session Found
              </div>
              <p className="text-amber-800">
                Your previous answers are saved (Question {resumableMeta.currentQ} of{" "}
                {resumableMeta.totalQ}
                {resumableMeta.secondsLeft !== null
                  ? ` • ${formatTime(resumableMeta.secondsLeft)} remaining`
                  : ""}
                ).
              </p>
              {finishSaved && <p>To close this attempt, submit the answers saved on the server.</p>}
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Candidate Name</span>
              <span className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{profile.full_name}</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-slate-500">Roll Number</span>
              <span className="font-mono font-semibold text-slate-900 [overflow-wrap:anywhere]">{profile.roll_no}</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-slate-500">University</span>
              <span className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{profile.university}</span>
            </div>
          </div>

          {(startError || !avail.available) && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
              {startError || avail.reason}
            </div>
          )}

          <div className="flex gap-3">
            <Link
              href={subjectBackHref}
              className="min-h-11 px-3 sm:px-4 py-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
            >
              Back
            </Link>
            <button
              onClick={finishSaved ? finishSavedAttempt : startOrResumeQuiz}
              disabled={(!avail.available && !finishSaved) || starting}
              className={`flex-1 font-semibold py-3 rounded-xl text-sm text-white transition ${
                resumableMeta
                  ? "bg-amber-600 hover:bg-amber-500 disabled:opacity-40"
                  : "bg-blue-950 hover:bg-blue-900 disabled:opacity-40"
              }`}
            >
              {starting
                ? "Please wait…"
                : finishSaved
                ? "Submit Saved Answers"
                : resumableMeta
                ? "Resume Assessment"
                : avail.available
                ? "Begin Assessment"
                : "Unavailable"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  const useFullscreenBlur = Boolean(quiz.settings.fullscreenBlurShield);
  const explanationsAllowed = Boolean(quiz.settings.allowExplanation);
  const answeredCount = activeQuestions.filter((_, idx) => Boolean(answers[idx])).length;
  const unansweredCount = activeQuestions.length - answeredCount;
  const saveIndicator = (
    <p role="status" className={saveStatus === "offline" ? "text-xs text-amber-800" : "text-xs text-slate-500"}>
      {saveStatus === "offline" ? "Answers are waiting to sync. Check your connection."
        : saveStatus === "saving" ? "Saving answers…" : "Answers saved"}
    </p>
  );

  // 3. ALL-AT-ONCE MODE
  if (!quiz.settings.oneAtATime) {
    return (
      <SecureExamShield
        active={true}
        studentName={profile.full_name}
        rollNo={profile.roll_no}
        requireFullscreen={useFullscreenBlur}
        enableBlurShield={useFullscreenBlur}
        onSilentViolation={handleSilentViolation}
      >
        <main className="min-h-screen bg-slate-50 text-slate-900 px-3 py-4 sm:px-4 sm:py-8 select-none">
          <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6">
            <div className="sticky top-0 bg-white/95 backdrop-blur px-4 py-3.5 border border-slate-200 rounded-xl flex flex-wrap justify-between items-center gap-x-3 gap-y-1 z-10">
              <div>
                <h1 className="font-bold text-sm text-slate-900">{quiz.title}</h1>
                <p className="text-xs text-slate-500">
                  {profile.full_name} ({profile.roll_no}) • Answered {answeredCount}/
                  {activeQuestions.length}
                </p>
              </div>
              {secondsLeft !== null && (
                <span className="flex items-center gap-1.5 text-amber-700 font-mono font-semibold text-sm tabular-nums">
                  <Clock className="w-4 h-4" /> {formatTime(secondsLeft)}
                </span>
              )}
            </div>

            {saveIndicator}
            {submitError && (
              <div role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-4 py-3 rounded-xl">
                {submitError}
              </div>
            )}

            {activeQuestions.map((q, idx) => {
              const isExpOpen = Boolean(explanationOpen[idx]);
              const canShowExp = explanationsAllowed && q.hasExplanation;

              return (
                <div
                  key={idx}
                  className={`grid grid-cols-1 ${
                    isExpOpen ? "lg:grid-cols-12" : ""
                  } gap-4 bg-white border border-slate-200 rounded-2xl p-5`}
                >
                  <div className={`${isExpOpen ? "lg:col-span-7" : ""} space-y-3`}>
                    <div className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                      <CanvasQuestionText text={`${idx + 1}. ${q.question}`} fontSize={15} />
                      {canShowExp && (
                        <button
                          type="button"
                          onClick={() => handleToggleQuestionExplanation(idx, q.qIndex)}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition ${
                            isExpOpen
                              ? "bg-amber-100 border-amber-300 text-amber-900"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-200"
                          }`}
                        >
                          <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                          {isExpOpen ? "Hide Note" : "Explanation"}
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => (
                        <button
                          key={oIdx}
                          type="button"
                          aria-pressed={answers[idx] === opt}
                          onClick={() => handleSelectOption(idx, opt)}
                          className={`w-full text-left px-4 py-2.5 rounded-xl border text-sm transition select-none ${
                            answers[idx] === opt
                              ? "bg-blue-50 border-blue-950 text-blue-950 font-medium"
                              : "bg-white border-slate-200 hover:border-slate-300 text-slate-700"
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {isExpOpen && (
                    <div className="lg:col-span-5 bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                        <span className="flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5" /> Instructor Explanation
                        </span>
                        <button
                          type="button"
                          onClick={() => setExplanationOpen((prev) => ({ ...prev, [idx]: false }))}
                          className="text-amber-700 hover:text-amber-950"
                        >
                          <PanelRightClose className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line">
                        {loadingExplanation[q.qIndex]
                          ? "Loading explanation..."
                          : explanationCache[q.qIndex]}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}

            <button
              onClick={requestSubmitWithCheck}
              disabled={submitting}
              className="w-full bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold py-3.5 rounded-xl text-sm"
            >
              {submitting ? "Grading Assessment..." : "Submit Assessment"}
            </button>
          </div>

          {showUnansweredConfirm && (
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-4 z-50">
              <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-lg">
                <h3 className="font-bold text-base text-slate-900">Submit Assessment?</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  You still have <strong>{unansweredCount}</strong> unanswered question
                  {unansweredCount === 1 ? "" : "s"}. Do you want to review them or submit now?
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    onClick={() => setShowUnansweredConfirm(false)}
                    className="min-h-11 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Review Questions
                  </button>
                  <button
                    onClick={executeFinalSubmit}
                    className="min-h-11 px-4 py-2 rounded-xl bg-blue-950 text-white text-xs font-semibold"
                  >
                    Submit Anyway
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </SecureExamShield>
    );
  }

  // 4. ONE QUESTION AT A TIME FOCUS PLAYER
  const currentQ = activeQuestions[currentIndex];
  const progressPct = ((currentIndex + 1) / activeQuestions.length) * 100;
  const canShowCurrentExplanation = explanationsAllowed && currentQ.hasExplanation;
  const isSplitOpen = canShowCurrentExplanation && Boolean(explanationOpen[currentIndex]);

  return (
    <SecureExamShield
      active={true}
      studentName={profile.full_name}
      rollNo={profile.roll_no}
      requireFullscreen={useFullscreenBlur}
      enableBlurShield={useFullscreenBlur}
      onSilentViolation={handleSilentViolation}
    >
      <main className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col items-center px-3 pb-6 pt-3 sm:px-5 sm:py-8 select-none">
        <div
          className={`w-full transition-all duration-300 space-y-4 ${
            isSplitOpen ? "max-w-5xl" : "max-w-2xl"
          }`}
        >
          {saveIndicator}
          {submitError && (
            <div role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-4 py-3 rounded-xl">
              {submitError}
            </div>
          )}

          <header className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{quiz.title}</div>
              {secondsLeft !== null && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-sm font-semibold tabular-nums ${
                    secondsLeft < 60 ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900"
                  }`}
                >
                  <Clock className="size-4" aria-hidden="true" /> {formatTime(secondsLeft)}
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-500 [overflow-wrap:anywhere]">
              {profile.full_name} <span className="font-mono">({profile.roll_no})</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-xs tabular-nums">
              <div>
                <p className="font-semibold text-slate-900">Question {currentIndex + 1} of {activeQuestions.length}</p>
                <p className="mt-0.5 text-slate-600">{answeredCount} answered</p>
              </div>
              {currentIndex < activeQuestions.length - 1 && (
                <button
                  type="button"
                  onClick={() => goToQuestionIndex(activeQuestions.length - 1)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-blue-950 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                >
                  <ArrowDownToLine className="size-4" aria-hidden="true" />
                  Go to last question
                </button>
              )}
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
              <div className="h-full bg-blue-950 motion-safe:transition-[width]" style={{ width: `${progressPct}%` }} />
            </div>
          </header>

          {/* Split-Screen Container */}
          <div
            className={`grid grid-cols-1 ${
              isSplitOpen ? "lg:grid-cols-12" : ""
            } gap-5 items-stretch`}
          >
            {/* Left / Primary Question Pane */}
            <div
              className={`${
                isSplitOpen ? "lg:col-span-7" : ""
              } bg-white border border-slate-200 min-w-0 rounded-2xl p-4 sm:p-8 space-y-5 sm:space-y-6 shadow-xs flex flex-col justify-between`}
            >
              <div className="space-y-5">
                <div className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                  <CanvasQuestionText text={currentQ.question} fontSize={18} />

                  {canShowCurrentExplanation && (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleQuestionExplanation(currentIndex, currentQ.qIndex)
                      }
                      className={`shrink-0 inline-flex items-center min-h-11 gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
                        isSplitOpen
                          ? "bg-amber-100 border-amber-300 text-amber-950"
                          : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900"
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                      {isSplitOpen ? "Hide Explanation" : "Show Explanation"}
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {currentQ.options.map((opt, idx) => {
                    const selected = answers[currentIndex] === opt;
                    const letter = String.fromCharCode(65 + idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleSelectOption(currentIndex, opt)}
                        className={`w-full min-h-12 text-left px-3 py-3 sm:px-4 sm:py-3.5 rounded-xl border text-sm transition flex items-center gap-2.5 sm:gap-3.5 select-none ${
                          selected
                            ? "bg-blue-50/80 border-blue-950 text-blue-950 font-semibold"
                            : "bg-white border-slate-200 hover:border-slate-300 text-slate-700"
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold border shrink-0 transition ${
                            selected
                              ? "bg-blue-950 border-blue-950 text-white"
                              : "bg-slate-50 border-slate-200 text-slate-600"
                          }`}
                        >
                          {letter}
                        </span>
                        <span className="min-w-0 leading-snug [overflow-wrap:anywhere]">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 sm:gap-3">
                {currentIndex > 0 ? (
                  <button
                    type="button"
                    onClick={() => goToQuestionIndex(currentIndex - 1)}
                    className="min-h-11 px-3 sm:px-4 py-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Previous
                  </button>
                ) : (
                  <span className="hidden sm:inline text-[11px] text-slate-400">
                    Press{" "}
                    <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600">
                      A–D
                    </kbd>{" "}
                    to select
                  </span>
                )}

                <button
                  onClick={handleNext}
                  disabled={submitting}
                  className="ml-auto bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold min-h-11 px-3 sm:px-6 py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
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

            {/* Right Split-Screen Pane: Instructor Explanation (Hidden until clicked) */}
            {isSplitOpen && (
              <aside className="lg:col-span-5 bg-white border-2 border-amber-200 rounded-2xl p-6 shadow-xs flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-amber-100 pb-3">
                    <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
                      <div className="w-7 h-7 rounded-lg bg-amber-100 flex items-center justify-center">
                        <BookOpen className="w-4 h-4 text-amber-800" />
                      </div>
                      <span>Answer Explanation</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setExplanationOpen((prev) => ({ ...prev, [currentIndex]: false }))
                      }
                      title="Close Split Panel"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                    >
                      <PanelRightClose className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="bg-amber-50/60 border border-amber-200/70 rounded-xl p-4 text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                    {loadingExplanation[currentQ.qIndex]
                      ? "Loading instructor note..."
                      : explanationCache[currentQ.qIndex]}
                  </div>
                </div>

                <p className="text-[11px] text-slate-400">
                  Instructor note from question bank • Automatically hides on next question
                </p>
              </aside>
            )}
          </div>
        </div>

        {/* Unanswered Confirmation Modal */}
        {showUnansweredConfirm && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-4 z-50">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-lg">
              <h3 className="font-bold text-base text-slate-900">Submit Assessment?</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                You have <strong>{unansweredCount}</strong> unanswered question
                {unansweredCount === 1 ? "" : "s"}. Jump to the first unanswered question or submit
                anyway?
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  onClick={() => {
                    setShowUnansweredConfirm(false);
                    const firstMissing = activeQuestions.findIndex((_, idx) => !answers[idx]);
                    if (firstMissing >= 0) goToQuestionIndex(firstMissing);
                  }}
                  className="min-h-11 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Go to Unanswered
                </button>
                <button
                  onClick={executeFinalSubmit}
                  className="min-h-11 px-4 py-2 rounded-xl bg-blue-950 text-white text-xs font-semibold"
                >
                  Submit Anyway
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </SecureExamShield>
  );
}

export default function StudentExamPortal() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Loading Quiz @ Case...
        </div>
      }
    >
      <StudentExamPortalInner />
    </Suspense>
  );
}
