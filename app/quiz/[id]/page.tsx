"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { GradedAnswer, QuizRecord, SanitizedQuestion, UserProfile, supabase } from "@/lib/supabase";
import {
  autosaveAttemptProgressAction,
  getQuestionExplanationAction,
  getStudentExamOverviewAction,
  startOrResumeAttemptAction,
  submitStudentAttemptAction,
} from "@/app/actions";
import { isQuizAvailableNow } from "@/lib/quiz-engine";
import { CanvasQuestionText, SecureExamShield } from "@/components/SecureExamShield";
import {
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
  } | null>(null);

  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<SanitizedQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [tabSwitches, setTabSwitches] = useState(0);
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
          setTabSwitches(res.latestCompleted.tabSwitches);
          setGradedList(res.latestCompleted.gradedList || []);
          setFinished(true);
        }
      }
    }

    if (id) initPortal();
  }, [id, router, isRetakeQuery]);

  const scheduleAutosave = useCallback(
    (nextAnswers: Record<number, string>, nextIdx: number, nextTabs: number) => {
      if (!attemptId || !accessToken || submittedRef.current) return;
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

      autosaveTimerRef.current = setTimeout(() => {
        autosaveAttemptProgressAction(accessToken, {
          attemptId,
          currentQ: nextIdx + 1,
          displayAnswers: nextAnswers,
          tabSwitches: nextTabs,
        });
      }, 350);
    },
    [attemptId, accessToken]
  );

  // Silent background integrity counter (never shown to student during the exam)
  const handleSilentViolation = useCallback(() => {
    if (!attemptId || finished || !quiz?.settings.trackTabSwitches) return;
    const nextCount = tabSwitchesRef.current + 1;
    tabSwitchesRef.current = nextCount;
    setTabSwitches(nextCount);
    scheduleAutosave(answersRef.current, currentIndexRef.current, nextCount);
  }, [attemptId, finished, quiz?.settings.trackTabSwitches, scheduleAutosave]);

  const handleSelectOption = useCallback(
    (qDisplayIdx: number, optText: string) => {
      setAnswers((prev) => {
        const updated = { ...prev, [qDisplayIdx]: optText };
        answersRef.current = updated;
        scheduleAutosave(updated, currentIndexRef.current, tabSwitchesRef.current);
        return updated;
      });
    },
    [scheduleAutosave]
  );

  const handleResetForRetake = () => {
    submittedRef.current = false;
    answersRef.current = {};
    tabSwitchesRef.current = 0;
    setAnswers({});
    setCurrentIndex(0);
    setSecondsLeft(null);
    setTabSwitches(0);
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
    const res = await getQuestionExplanationAction(accessToken, {
      attemptId,
      qIndex: canonicalQIndex,
    });
    setLoadingExplanation((prev) => ({ ...prev, [canonicalQIndex]: false }));

    if (res.ok && res.explanation) {
      setExplanationCache((prev) => ({ ...prev, [canonicalQIndex]: res.explanation! }));
    } else {
      setExplanationCache((prev) => ({
        ...prev,
        [canonicalQIndex]: res.error || "Explanation unavailable.",
      }));
    }
  };

  const startOrResumeQuiz = async () => {
    if (!quiz || !accessToken || starting) return;
    setStarting(true);
    setStartError("");
    setSubmitError("");
    submittedRef.current = false;

    const res = await startOrResumeAttemptAction(accessToken, quiz.id);
    setStarting(false);

    if (!res.ok || !res.attemptId || !res.questions) {
      setStartError(res.error || "Unable to start assessment session.");
      return;
    }

    const useFullscreenBlur = quiz.settings.fullscreenBlurShield !== false;
    if (useFullscreenBlur) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Proceed smoothly if browser restricts fullscreen
      }
    }

    const restored = res.restoredAnswers || {};
    const restoredIdx = res.currentIndex ?? 0;
    const restoredTabs = res.tabSwitches ?? 0;

    answersRef.current = restored;
    currentIndexRef.current = restoredIdx;
    tabSwitchesRef.current = restoredTabs;

    setActiveQuestions(res.questions);
    setTotalAnsweredQuestions(res.questions.length);
    setCurrentIndex(restoredIdx);
    setAnswers(restored);
    setTabSwitches(restoredTabs);
    setExplanationOpen({});
    setExplanationCache({});
    setAttemptId(res.attemptId);
    setSecondsLeft(res.secondsLeft ?? null);
  };

  const executeFinalSubmit = useCallback(async () => {
    if (submittedRef.current || !attemptId || !accessToken) return;
    submittedRef.current = true;
    setShowUnansweredConfirm(false);
    setSubmitError("");
    setSubmitting(true);

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    const res = await submitStudentAttemptAction(accessToken, {
      attemptId,
      displayAnswers: answersRef.current,
      tabSwitches: tabSwitchesRef.current,
    });

    setSubmitting(false);

    if (res.ok) {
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

  const requestSubmitWithCheck = useCallback(() => {
    const unanswered = activeQuestions.filter((_, idx) => !answersRef.current[idx]).length;
    if (unanswered > 0) {
      setShowUnansweredConfirm(true);
      return;
    }
    executeFinalSubmit();
  }, [activeQuestions, executeFinalSubmit]);

  useEffect(() => {
    if (secondsLeft === null || finished || !attemptId) return;
    if (secondsLeft <= 0) {
      executeFinalSubmit();
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((s) => (s !== null ? Math.max(0, s - 1) : null));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft, finished, attemptId, executeFinalSubmit]);

  const goToQuestionIndex = useCallback(
    (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= activeQuestions.length) return;
      setCurrentIndex(nextIdx);
      currentIndexRef.current = nextIdx;
      scheduleAutosave(answersRef.current, nextIdx, tabSwitchesRef.current);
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
      if (e.ctrlKey || e.metaKey || e.altKey) return;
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
      } else if (e.key === "Enter" && answersRef.current[currentIndex]) {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    attemptId,
    finished,
    quiz?.settings.oneAtATime,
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
              {quiz.settings.allowResume ? " • Auto-Save Resume" : ""}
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
            </div>
          )}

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

          {(startError || !avail.available) && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
              {startError || avail.reason}
            </div>
          )}

          <div className="flex gap-3">
            <Link
              href={subjectBackHref}
              className="px-4 py-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
            >
              Back
            </Link>
            <button
              onClick={startOrResumeQuiz}
              disabled={!avail.available || starting}
              className={`flex-1 font-semibold py-3 rounded-xl text-sm text-white transition ${
                resumableMeta
                  ? "bg-amber-600 hover:bg-amber-500 disabled:opacity-40"
                  : "bg-blue-950 hover:bg-blue-900 disabled:opacity-40"
              }`}
            >
              {starting
                ? "Restoring Session..."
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

  const useFullscreenBlur = quiz.settings.fullscreenBlurShield !== false;
  const explanationsAllowed = Boolean(quiz.settings.allowExplanation);
  const answeredCount = activeQuestions.filter((_, idx) => Boolean(answers[idx])).length;
  const unansweredCount = activeQuestions.length - answeredCount;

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
        <main className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4 select-none">
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="sticky top-0 bg-white/95 backdrop-blur px-4 py-3.5 border border-slate-200 rounded-xl flex justify-between items-center z-10">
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

            {submitError && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-4 py-3 rounded-xl">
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
                    <div className="flex items-start justify-between gap-3">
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
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setShowUnansweredConfirm(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Review Questions
                  </button>
                  <button
                    onClick={executeFinalSubmit}
                    className="px-4 py-2 rounded-xl bg-blue-950 text-white text-xs font-semibold"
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
      <main className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-center items-center p-4 select-none">
        <div
          className={`w-full transition-all duration-300 space-y-4 ${
            isSplitOpen ? "max-w-5xl" : "max-w-2xl"
          }`}
        >
          {submitError && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-4 py-3 rounded-xl">
              {submitError}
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

          {/* Question Navigator Pills */}
          <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-2.5">
            {activeQuestions.map((_, idx) => {
              const isAnswered = Boolean(answers[idx]);
              const isCurrent = idx === currentIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => goToQuestionIndex(idx)}
                  className={`w-7 h-7 rounded-lg text-[11px] font-bold tabular-nums transition border ${
                    isCurrent
                      ? "bg-blue-950 text-white border-blue-950"
                      : isAnswered
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                      : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-950 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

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
              } bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs flex flex-col justify-between`}
            >
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <CanvasQuestionText text={currentQ.question} fontSize={18} />

                  {canShowCurrentExplanation && (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleQuestionExplanation(currentIndex, currentQ.qIndex)
                      }
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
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
                        onClick={() => handleSelectOption(currentIndex, opt)}
                        className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm transition flex items-center gap-3.5 select-none ${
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
                        <span className="leading-snug">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                {currentIndex > 0 ? (
                  <button
                    type="button"
                    onClick={() => goToQuestionIndex(currentIndex - 1)}
                    className="px-4 py-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5"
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
                  className="ml-auto bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold px-6 py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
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
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => {
                    setShowUnansweredConfirm(false);
                    const firstMissing = activeQuestions.findIndex((_, idx) => !answers[idx]);
                    if (firstMissing >= 0) goToQuestionIndex(firstMissing);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Go to Unanswered
                </button>
                <button
                  onClick={executeFinalSubmit}
                  className="px-4 py-2 rounded-xl bg-blue-950 text-white text-xs font-semibold"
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