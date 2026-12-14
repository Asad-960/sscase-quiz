"use client";
import { Suspense } from "react";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { GrandQuizForm } from "./grand-quiz-form";
import { importQuestions } from "@/lib/question-import";
import { supabase } from "@/lib/supabase";
import type { QuestionItem, QuizRecord, SubjectEnrollmentRecord, SubjectRecord } from "@/lib/types";
import {
  createSubjectQuizAction,
  deleteTeacherQuizAction,
  toggleQuizSettingAction,
} from "@/app/actions/teacher-quizzes";
import {
  getTeacherSubjectDetailAction,
  regenerateSubjectInviteAction,
  removeStudentFromSubjectAction,
  updateSubjectAction,
} from "@/app/actions/teacher-subjects";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileEdit,
  FileJson,
  FileSpreadsheet,
  LayoutList,
  Lightbulb,
  PlayCircle,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserMinus,
  Users,
} from "lucide-react";

const SAMPLE_JSON = [
  {
    question: "Which data structure operates on a Last-In, First-Out (LIFO) principle?",
    options: ["Queue", "Stack", "Linked List", "Hash Table"],
    correctAnswer: "Stack",
    explanation: "A Stack pushes and pops elements from the same top end.",
  },
  {
    question: "What is the worst-case time complexity of Binary Search?",
    options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
    correctAnswer: "O(log n)",
    explanation: "Each comparison halves the remaining search interval.",
  },
];

function TeacherSubjectDetailPageInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState("");
  const [subject, setSubject] = useState<SubjectRecord | null>(null);
  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);
  const [enrollments, setEnrollments] = useState<SubjectEnrollmentRecord[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const [activeTab, setActiveTab] = useState<"quizzes" | "create" | "grand" | "students">("quizzes");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedQuizId, setCopiedQuizId] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [grandQuizPublished, setGrandQuizPublished] = useState(false);
  const [grandQuizRefreshError, setGrandQuizRefreshError] = useState(false);

  // Quiz Uploader State
  const [quizTitle, setQuizTitle] = useState("");
  const [importing, setImporting] = useState(false);
  const [adminCode, setAdminCode] = useState("");
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [formatTab, setFormatTab] = useState<"json" | "excel">("json");
  const [copiedSample, setCopiedSample] = useState(false);

  const [questionCount, setQuestionCount] = useState<number>(30);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [oneAtATime, setOneAtATime] = useState(true);
  const [timerMinutes, setTimerMinutes] = useState<number>(20);
  const [showReviewAfterSubmit, setShowReviewAfterSubmit] = useState(true);
  const [trackTabSwitches, setTrackTabSwitches] = useState(true);
  const [fullscreenBlurShield, setFullscreenBlurShield] = useState(false);
  const [allowRetakes, setAllowRetakes] = useState(true);
  const [allowResume, setAllowResume] = useState(true);
  const [allowExplanation, setAllowExplanation] = useState(false);
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [publishing, setPublishing] = useState(false);

  const loadSubjectData = useCallback(async (token: string) => {
    const res = await getTeacherSubjectDetailAction(token, id);
    if (!res.ok || !res.subject) {
      router.replace("/teacher");
      return;
    }
    setSubject(res.subject);
    setQuizzes(res.quizzes || []);
    setEnrollments(res.enrollments || []);
  }, [id, router]);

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
      await loadSubjectData(session.access_token);
      setLoading(false);
    }

    if (id) init();
  }, [id, router, loadSubjectData]);

  const copyInviteLink = () => {
    if (!subject) return;
    navigator.clipboard.writeText(`${window.location.origin}/join/${subject.invite_code}`);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleToggleInviteActive = async () => {
    if (!subject || !accessToken) return;
    const nextState = !subject.is_invite_active;
    const res = await updateSubjectAction(accessToken, subject.id, {
      course_code: subject.course_code,
      title: subject.title,
      section: subject.section,
      description: subject.description,
      is_invite_active: nextState,
    });
    if (res.ok) {
      setSubject({ ...subject, is_invite_active: nextState });
    }
  };

  const handleRegenerateInvite = async () => {
    if (!subject || !accessToken) return;
    if (!window.confirm("Generate a new invitation link? The old link will stop working.")) return;
    const res = await regenerateSubjectInviteAction(accessToken, subject.id);
    if (res.ok && res.inviteCode) {
      setSubject({ ...subject, invite_code: res.inviteCode, is_invite_active: true });
    }
  };

  const handleExportGradebook = async () => {
    if (!subject || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const result = await getTeacherSubjectDetailAction(session?.access_token || "", subject.id);
      if (!result.ok || !result.gradebookRows) {
        setExportError(result.error || "Unable to load current grades.");
        return;
      }
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(result.gradebookRows.length
        ? result.gradebookRows
        : [{ Notice: "No students enrolled in this subject yet." }]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Subject_Gradebook");
      const safeName = (subject.course_code || subject.title).replace(/[^a-zA-Z0-9_-]/g, "_");
      XLSX.writeFile(wb, `${safeName}_Gradebook.xlsx`);
    } catch {
      setExportError("Unable to export the gradebook. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const handleToggleQuizSetting = async (
    quiz: QuizRecord,
    patch: {
      is_active?: boolean;
      allowRetakes?: boolean;
      allowExplanation?: boolean;
      allowResume?: boolean;
    }
  ) => {
    setQuizzes((prev) =>
      prev.map((q) => {
        if (q.id !== quiz.id) return q;
        return {
          ...q,
          is_active: patch.is_active !== undefined ? patch.is_active : q.is_active,
          settings: {
            ...q.settings,
            ...(patch.allowRetakes !== undefined ? { allowRetakes: patch.allowRetakes } : {}),
            ...(patch.allowExplanation !== undefined
              ? { allowExplanation: patch.allowExplanation }
              : {}),
            ...(patch.allowResume !== undefined ? { allowResume: patch.allowResume } : {}),
          },
        };
      })
    );

    const res = await toggleQuizSettingAction(accessToken, quiz.id, patch);
    if (!res.ok) {
      alert(res.error || "Failed to update quiz setting.");
      await loadSubjectData(accessToken);
    }
  };

  const handleDeleteQuiz = async (quiz: QuizRecord) => {
    if (!window.confirm(`Delete "${quiz.title}" permanently?`)) return;
    const res = await deleteTeacherQuizAction(accessToken, quiz.id);
    if (!res.ok) {
      alert(res.error || "Failed to delete quiz.");
      return;
    }
    await loadSubjectData(accessToken);
  };

  const handleRemoveStudent = async (enr: SubjectEnrollmentRecord) => {
    const name = enr.student?.full_name || "this student";
    if (!window.confirm(`Remove ${name} from ${subject?.title}?`)) return;
    const res = await removeStudentFromSubjectAction(accessToken, id, enr.student_id);
    if (!res.ok) {
      alert(res.error || "Failed to remove student.");
      return;
    }
    await loadSubjectData(accessToken);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setFileName(file.name);
    setParseError("");
    setQuestions([]);
    setImporting(true);
    try {
      const parsed = await importQuestions(file);
      setQuestions(parsed);
      setQuestionCount(Math.min(30, parsed.length));
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "Unable to read the question file.");
    } finally {
      setImporting(false);
    }
  };

  const downloadTemplate = async (type: "json" | "xlsx") => {
    if (type === "json") {
      const blob = new Blob([JSON.stringify(SAMPLE_JSON, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "quiz_template.json";
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.aoa_to_sheet([
        ["Question", "Option A", "Option B", "Option C", "Option D", "Correct Answer", "Note / Explanation"],
        [
          "Which data structure operates on a LIFO principle?",
          "Queue",
          "Stack",
          "Linked List",
          "Hash Table",
          "Stack",
          "Stacks push and pop elements from the top.",
        ],
        [
          "What is the worst-case time complexity of Binary Search?",
          "O(1)",
          "O(log n)",
          "O(n)",
          "O(n log n)",
          "B",
          "Binary search halves the search space on each step.",
        ],
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Questions");
      XLSX.writeFile(wb, "quiz_template.xlsx");
    }
  };

  const handlePublishQuiz = async () => {
    if (!subject || questions.length === 0) {
      setParseError("Please upload a valid JSON, Excel, or CSV question file.");
      return;
    }
    if (!quizTitle.trim()) {
      setParseError("Please enter a Quiz Title.");
      return;
    }

    setPublishing(true);
    setParseError("");

    const res = await createSubjectQuizAction(accessToken, {
      subject_id: subject.id,
      title: quizTitle.trim(),
      admin_code: adminCode.trim(),
      questions,
      opens_at: opensAt ? new Date(opensAt).toISOString() : null,
      closes_at: closesAt ? new Date(closesAt).toISOString() : null,
      settings: {
        questionCount: Math.min(Math.max(1, questionCount), questions.length),
        shuffleQuestions,
        shuffleOptions,
        oneAtATime,
        timerMinutes: Math.max(0, timerMinutes),
        showReviewAfterSubmit,
        trackTabSwitches,
        fullscreenBlurShield,
        allowRetakes,
        allowResume,
        allowExplanation,
      },
    });

    setPublishing(false);
    if (!res.ok) {
      setParseError(res.error || "Failed to publish quiz.");
      return;
    }

    setQuizTitle("");
    setQuestions([]);
    setFileName("");
    setOpensAt("");
    setClosesAt("");
    await loadSubjectData(accessToken);
    setActiveTab("quizzes");
  };

  if (loading || !subject) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Subject Workspace...
      </div>
    );
  }

  const notesCount = questions.filter((q) => Boolean(q.explanation)).length;
  const sLower = studentSearch.trim().toLowerCase();
  const filteredEnrollments = enrollments.filter((e) => {
    const st = e.student;
    if (!sLower) return true;
    return (
      (st?.full_name || "").toLowerCase().includes(sLower) ||
      (st?.roll_no || "").toLowerCase().includes(sLower) ||
      (st?.email || "").toLowerCase().includes(sLower) ||
      (st?.university || "").toLowerCase().includes(sLower)
    );
  });

  return (
    <main className="management-layout min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 flex items-center justify-between gap-2 py-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/teacher"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 px-3 py-1.5 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> My Subjects
            </Link>
            <div className="hidden h-4 w-px bg-slate-200 sm:block" />
            <div className="hidden items-center gap-2 sm:flex">
              <BookOpen className="w-4 h-4 text-blue-950" />
              <span className="font-bold text-sm text-slate-900">Quiz @ Case</span>
            </div>
          </div>

          <button
            onClick={handleExportGradebook}
            disabled={exporting}
            className="text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 min-h-11 px-2.5 py-2 sm:px-3.5 rounded-xl flex items-center gap-1.5 transition"
          >
            <Download className="size-4 shrink-0" aria-hidden="true" /> {exporting ? "Exporting…" : "Export Gradebook"}
          </button>
        </div>
      </header>
      {exportError && <p role="alert" className="mx-auto max-w-7xl px-4 pt-3 text-sm text-rose-700">{exportError}</p>}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5 sm:py-8 sm:space-y-6">
        {/* Subject Banner & Invite Controls */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col [overflow-wrap:anywhere] lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-xs text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                {subject.course_code || "SUBJECT"}
              </span>
              {subject.section && (
                <span className="text-xs text-slate-500 font-medium">{subject.section}</span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{subject.title}</h1>
            <p className="text-xs text-slate-500">
              {enrollments.length} Enrolled Students • {quizzes.length} Assessments
            </p>
          </div>

          {/* Student Invitation Link Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 max-w-md w-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">Student Invitation Link</span>
              <button
                onClick={handleToggleInviteActive}
                className={`text-[11px] font-semibold min-h-11 px-3 rounded-full border ${
                  subject.is_invite_active
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-slate-200 text-slate-600 border-slate-300"
                }`}
              >
                {subject.is_invite_active ? "Active" : "Paused"}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-700 truncate">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/join/${subject.invite_code}`
                  : `/join/${subject.invite_code}`}
              </code>
              <button
                onClick={copyInviteLink}
                className="min-h-11 px-3 py-1.5 rounded-lg bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedInvite ? "Copied" : "Copy"}
              </button>
              <button
                onClick={handleRegenerateInvite}
                title="Generate New Invite Code"
                aria-label="Generate new invite code"
                className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <div className="grid grid-cols-2 gap-1 bg-white min-[450px]:grid-cols-4 p-1 rounded-xl border border-slate-200 sm:flex sm:w-fit">
          <button
            onClick={() => setActiveTab("quizzes")}
            className={`flex min-h-11 items-center justify-center gap-1 px-1 py-2 text-center rounded-lg text-xs font-semibold transition sm:gap-1.5 sm:px-4 ${
              activeTab === "quizzes"
                ? "bg-blue-950 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <LayoutList className="hidden size-3.5 shrink-0 sm:block" /> Subject Quizzes ({quizzes.length})
          </button>
          <button
            onClick={() => setActiveTab("create")}
            className={`flex min-h-11 items-center justify-center gap-1 px-1 py-2 text-center rounded-lg text-xs font-semibold transition sm:gap-1.5 sm:px-4 ${
              activeTab === "create"
                ? "bg-blue-950 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Plus className="hidden size-3.5 shrink-0 sm:block" /> Upload New Quiz
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("grand")}
            aria-pressed={activeTab === "grand"}
            className={`min-h-11 rounded-lg p-2 text-xs font-semibold sm:px-4 ${
              activeTab === "grand" ? "bg-blue-950 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Grand Quiz
          </button>
          <button
            onClick={() => setActiveTab("students")}
            className={`flex min-h-11 items-center justify-center gap-1 px-1 py-2 text-center rounded-lg text-xs font-semibold transition sm:gap-1.5 sm:px-4 ${
              activeTab === "students"
                ? "bg-blue-950 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="hidden size-3.5 shrink-0 sm:block" /> Enrolled Students ({enrollments.length})
          </button>
        </div>

        {activeTab === "quizzes" && grandQuizPublished && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            {grandQuizRefreshError
              ? "Grand Quiz published. Reload this page to refresh the quiz list."
              : "Grand Quiz published with a fixed question set."}
          </p>
        )}

        {activeTab === "grand" && (
          <GrandQuizForm
            accessToken={accessToken}
            subjectId={subject.id}
            quizzes={quizzes}
            onPublished={() => {
              setGrandQuizPublished(true);
              setGrandQuizRefreshError(false);
              setActiveTab("quizzes");
              void loadSubjectData(accessToken).catch(() => setGrandQuizRefreshError(true));
            }}
          />
        )}

        {/* TAB 1: SUBJECT QUIZZES */}
        {activeTab === "quizzes" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {quizzes.length === 0 ? (
              <div className="p-14 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-800">
                  No quizzes published in this subject yet.
                </p>
                <button
                  onClick={() => setActiveTab("create")}
                  className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Upload First Quiz
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Subject assessments" className="management-records w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4">Quiz Title</th>
                      <th className="py-3.5 px-4">Pool / Exam</th>
                      <th className="py-3.5 px-4">Attempts</th>
                      <th className="py-3.5 px-4">Rules &amp; Feature Toggles</th>
                      <th className="py-3.5 px-4 text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {quizzes.map((q) => (
                      <tr key={q.id} className="hover:bg-slate-50/70">
                        <th scope="row" className="py-4 px-4">
                          <div className="font-bold text-slate-900 text-sm">{q.title}</div>
                          {q.settings.isGrandQuiz && (
                            <span className="mt-1 inline-block rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-950">
                              Grand Quiz
                            </span>
                          )}
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Monitor Passcode:{" "}
                            <span className="font-mono text-slate-600">{q.admin_code}</span>
                            {q.opens_at &&
                              ` • Opens ${new Date(q.opens_at).toLocaleDateString()}`}
                          </div>
                        </th>

                        <td data-label="Pool / Exam" className="py-4 px-4 text-slate-600 tabular-nums">
                          {q.settings.questionCount} of {q.question_pool_size ?? 0} Qs
                          <div className="text-[11px] text-slate-400">
                            {q.settings.timerMinutes > 0
                              ? `${q.settings.timerMinutes} mins`
                              : "Untimed"}
                          </div>
                        </td>

                        <td data-label="Attempts" className="py-4 px-4 font-bold text-slate-900 text-sm tabular-nums">
                          {q.attempt_count ?? 0}
                        </td>

                        <td data-label="Rules & Feature Toggles" className="py-4 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              onClick={() =>
                                handleToggleQuizSetting(q, { is_active: !q.is_active })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${
                                q.is_active
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              {q.is_active ? "Open" : "Closed"}
                            </button>

                            <button
                              onClick={() =>
                                handleToggleQuizSetting(q, {
                                  allowResume: !q.settings.allowResume,
                                })
                              }
                              title="Allow students to resume after network disconnect"
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${
                                q.settings.allowResume
                                  ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                  : "bg-slate-50 text-slate-500 border-slate-200"
                              }`}
                            >
                              <PlayCircle className="w-3 h-3" />
                              {q.settings.allowResume ? "Resume: On" : "Resume: Off"}
                            </button>

                            <button
                              onClick={() =>
                                handleToggleQuizSetting(q, {
                                  allowRetakes: !q.settings.allowRetakes,
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${
                                q.settings.allowRetakes
                                  ? "bg-blue-50 text-blue-950 border-blue-200"
                                  : "bg-slate-50 text-slate-500 border-slate-200"
                              }`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              {q.settings.allowRetakes ? "Retakes: On" : "Retakes: Off"}
                            </button>

                            <button
                              onClick={() =>
                                handleToggleQuizSetting(q, {
                                  allowExplanation: !q.settings.allowExplanation,
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${
                                q.settings.allowExplanation
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-slate-50 text-slate-500 border-slate-200"
                              }`}
                            >
                              <Lightbulb className="w-3 h-3" />
                              {q.settings.allowExplanation ? "Notes: On" : "Notes: Off"}
                            </button>
                          </div>
                        </td>

                        <td data-label="Controls" className="py-4 px-4">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(
                                  `${window.location.origin}/quiz/${q.id}`
                                );
                                setCopiedQuizId(q.id);
                                setTimeout(() => setCopiedQuizId(null), 2000);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium flex items-center gap-1"
                            >
                              {copiedQuizId === q.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              Link
                            </button>

                            <Link
                              href={`/teacher/quizzes/${q.id}/edit`}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1"
                            >
                              <FileEdit className="w-3.5 h-3.5" /> Edit
                            </Link>

                            <Link
                              href={`/admin/${q.id}`}
                              className="px-3 py-1.5 rounded-lg bg-blue-950 hover:bg-blue-900 text-white font-semibold flex items-center gap-1"
                            >
                              <Radio className="w-3.5 h-3.5" /> Monitor
                            </Link>

                            <button
                              onClick={() => handleDeleteQuiz(q)}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: UPLOAD NEW QUIZ */}
        {activeTab === "create" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 [&>*]:min-w-0">
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base text-slate-900">1. Import Question Bank</h2>
                  <span className="text-xs text-slate-500">JSON, Excel (.xlsx), or CSV</span>
                </div>

                <label className="group flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-blue-900 bg-slate-50/70 hover:bg-blue-50/30 rounded-xl p-8 cursor-pointer transition">
                  <div className="w-11 h-11 rounded-full bg-white border border-slate-200 flex items-center justify-center mb-3">
                    <Upload className="w-5 h-5 text-blue-950" />
                  </div>
                  <span className="font-semibold text-sm text-slate-800">
                    {fileName ? fileName : "Click to upload .json, .xlsx, or .csv"}
                  </span>
                  <span className="text-xs text-slate-500 mt-1">
                    Last column (Col G / notes) is imported as the answer explanation
                  </span>
                  <input
                    type="file"
                    accept=".json,.xlsx,.xls,.csv"
                    onChange={handleFileUpload}
                    disabled={importing}
                    className="hidden"
                  />
                </label>

                {parseError && (
                  <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-4 py-3 rounded-xl">
                    {parseError}
                  </div>
                )}

                {questions.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 px-4 py-3 rounded-xl">
                      <div className="flex items-center gap-2 text-emerald-800 text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {questions.length} questions parsed ({notesCount} with explanation notes)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPreview(!showPreview)}
                        className="text-xs font-semibold text-emerald-800 hover:underline flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {showPreview ? "Hide" : "Preview"}
                        {showPreview ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    </div>

                    {showPreview && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 max-h-60 overflow-y-auto text-xs">
                        {questions.slice(0, 5).map((q, idx) => (
                          <div
                            key={idx}
                            className="border-b border-slate-200 pb-2.5 last:border-none last:pb-0"
                          >
                            <p className="font-semibold text-slate-900">
                              {idx + 1}. {q.question}
                            </p>
                            <p className="text-emerald-700 mt-1">Correct: {q.correctAnswer}</p>
                            {q.explanation && (
                              <p className="text-slate-500 mt-0.5">Note: {q.explanation}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-sm text-slate-900">
                    Accepted File Formats &amp; Templates
                  </h3>
                  <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs">
                    <button
                      type="button"
                      onClick={() => setFormatTab("json")}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition ${
                        formatTab === "json"
                          ? "bg-white text-slate-900 font-semibold shadow-2xs"
                          : "text-slate-600"
                      }`}
                    >
                      <FileJson className="w-3.5 h-3.5" /> JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormatTab("excel")}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition ${
                        formatTab === "excel"
                          ? "bg-white text-slate-900 font-semibold shadow-2xs"
                          : "text-slate-600"
                      }`}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel / CSV
                    </button>
                  </div>
                </div>

                {formatTab === "json" ? (
                  <div className="space-y-3">
                    <div className="relative">
                      <pre className="bg-slate-900 text-slate-100 rounded-xl p-4 text-xs overflow-x-auto leading-relaxed">
                        {JSON.stringify(SAMPLE_JSON, null, 2)}
                      </pre>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(JSON.stringify(SAMPLE_JSON, null, 2));
                          setCopiedSample(true);
                          setTimeout(() => setCopiedSample(false), 2000);
                        }}
                        className="absolute top-3 right-3 bg-slate-800 hover:bg-slate-700 text-white px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1"
                      >
                        {copiedSample ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedSample ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>Supports &quot;explanation&quot; or &quot;note&quot; key per question.</span>
                      <button
                        type="button"
                        onClick={() => downloadTemplate("json")}
                        className="text-blue-950 font-semibold hover:underline flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Download .json
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table aria-label="Spreadsheet example" className="management-records w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="p-2.5">Col A: Question</th>
                            <th className="p-2.5">Col B–E: Options</th>
                            <th className="p-2.5">Col F: Answer</th>
                            <th className="p-2.5">Col G: Note / Explanation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          <tr>
                            <th scope="row" className="p-2.5">LIFO structure?</th>
                            <td data-label="Col B–E: Options" className="p-2.5">Queue | Stack | List | Tree</td>
                            <td data-label="Col F: Answer" className="p-2.5 font-semibold text-emerald-700">Stack</td>
                            <td data-label="Col G: Note / Explanation" className="p-2.5 text-slate-500">Pushes/pops from top</td>
                          </tr>
                          <tr>
                            <th scope="row" className="p-2.5">Binary search?</th>
                            <td data-label="Col B–E: Options" className="p-2.5">O(1) | O(log n) | O(n) | O(n²)</td>
                            <td data-label="Col F: Answer" className="p-2.5 font-semibold text-emerald-700">B</td>
                            <td data-label="Col G: Note / Explanation" className="p-2.5 text-slate-500">Halves space each step</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>Header row 1 is skipped automatically.</span>
                      <button
                        type="button"
                        onClick={() => downloadTemplate("xlsx")}
                        className="text-blue-950 font-semibold hover:underline flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Download .xlsx
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <h2 className="font-bold text-base text-slate-900">2. Assessment Configuration</h2>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Quiz Title <span className="text-rose-600">*</span>
                    </label>
                    <input
                      placeholder="Quiz 1 — Trees & Graphs"
                      value={quizTitle}
                      onChange={(e) => setQuizTitle(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      TA / Invigilator Passcode (Shared Monitor Link)
                    </label>
                    <input
                      value={adminCode}
                      placeholder="Leave blank to generate"
                      onChange={(e) => setAdminCode(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Questions / Student
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={questions.length || 500}
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                        className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Timer (Mins, 0=Off)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={timerMinutes}
                        onChange={(e) => setTimerMinutes(Number(e.target.value))}
                        className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Opens At (Optional)
                      </label>
                      <input
                        type="datetime-local"
                        value={opensAt}
                        onChange={(e) => setOpensAt(e.target.value)}
                        className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Closes At (Optional)
                      </label>
                      <input
                        type="datetime-local"
                        value={closesAt}
                        onChange={(e) => setClosesAt(e.target.value)}
                        className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  {[
                    {
                      label: "One question at a time (Focus Mode)",
                      state: oneAtATime,
                      setter: setOneAtATime,
                    },
                    {
                      label: "Randomize question order per student",
                      state: shuffleQuestions,
                      setter: setShuffleQuestions,
                    },
                    {
                      label: "Randomize A/B/C/D option order",
                      state: shuffleOptions,
                      setter: setShuffleOptions,
                    },
                    {
                      label: "Detect browser tab switches",
                      state: trackTabSwitches,
                      setter: setTrackTabSwitches,
                    },
                    {
                      label: "Fullscreen & Blur Shield (Anti-Cheat)",
                      state: fullscreenBlurShield,
                      setter: setFullscreenBlurShield,
                      highlight: true,
                    },
                    {
                      label: "Show answer key review on submit",
                      state: showReviewAfterSubmit,
                      setter: setShowReviewAfterSubmit,
                    },
                    {
                      label: "Allow students to resume if disconnected",
                      state: allowResume,
                      setter: setAllowResume,
                    },
                    {
                      label: "Allow students to retake quiz",
                      state: allowRetakes,
                      setter: setAllowRetakes,
                    },
                    {
                      label: "Allow question explanations (Split-panel from Notes)",
                      state: allowExplanation,
                      setter: setAllowExplanation,
                    },
                  ].map((rule, idx) => (
                    <label
                      key={idx}
                      className={`flex items-center justify-between border px-3.5 py-2 rounded-xl cursor-pointer text-xs ${
                        rule.highlight
                          ? "bg-blue-50/70 border-blue-200"
                          : "bg-slate-50 border-slate-200"
                      }`}
                    >
                      <span
                        className={`font-medium ${
                          rule.highlight ? "text-blue-950" : "text-slate-700"
                        }`}
                      >
                        {rule.label}
                      </span>
                      <input
                        type="checkbox"
                        checked={rule.state}
                        onChange={(e) => rule.setter(e.target.checked)}
                        className="accent-blue-950 w-4 h-4"
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handlePublishQuiz}
                  disabled={publishing || importing || questions.length === 0}
                  className="w-full bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold py-3 rounded-xl text-sm transition"
                >
                  {publishing ? "Publishing Assessment..." : "Publish to Subject"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: ENROLLED STUDENTS ROSTER */}
        {activeTab === "students" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
              <div className="text-xs text-slate-600">
                Showing <strong className="text-slate-900">{filteredEnrollments.length}</strong>{" "}
                enrolled students in <strong>{subject.title}</strong>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Filter by name, roll no, email..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="w-full min-h-11 pl-8 pr-3 py-2 bg-white border border-slate-200 focus:border-blue-900 focus:outline-none rounded-xl text-xs sm:w-64"
                />
              </div>
            </div>

            {filteredEnrollments.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <p className="text-sm font-medium text-slate-600">No students enrolled yet.</p>
                <p className="text-xs text-slate-500">
                  Copy and share the Student Invitation Link above so students can join this course.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Enrolled students" className="management-records w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4">Student Name</th>
                      <th className="py-3.5 px-4">Roll No</th>
                      <th className="py-3.5 px-4">University</th>
                      <th className="py-3.5 px-4">Email</th>
                      <th className="py-3.5 px-4">Completed Quizzes</th>
                      <th className="py-3.5 px-4">Enrolled On</th>
                      <th className="py-3.5 px-4 text-right">Roster Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEnrollments.map((enr) => (
                      <tr key={enr.id} className="hover:bg-slate-50/70">
                        <th scope="row" className="py-3.5 px-4 font-bold text-slate-900">
                          {enr.student?.full_name || "Student"}
                        </th>
                        <td data-label="Roll No" className="py-3.5 px-4 font-mono font-semibold text-blue-950">
                          {enr.student?.roll_no || "—"}
                        </td>
                        <td data-label="University" className="py-3.5 px-4 text-slate-600">
                          {enr.student?.university || "—"}
                        </td>
                        <td data-label="Email" className="py-3.5 px-4 font-mono text-slate-600">
                          {enr.student?.email || "—"}
                        </td>
                        <td data-label="Completed Quizzes" className="py-3.5 px-4 tabular-nums font-semibold text-slate-800">
                          {enr.completed_quizzes ?? 0} / {quizzes.length}
                        </td>
                        <td data-label="Enrolled On" className="py-3.5 px-4 text-slate-400">
                          {new Date(enr.enrolled_at).toLocaleDateString()}
                        </td>
                        <td data-label="Roster Action" className="py-3.5 px-4 text-right">
                          <button
                            onClick={() => handleRemoveStudent(enr)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold transition"
                          >
                            <UserMinus className="w-3.5 h-3.5" /> Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export default function TeacherSubjectDetailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">Loading...</div>}>
      <TeacherSubjectDetailPageInner />
    </Suspense>
  );
}
