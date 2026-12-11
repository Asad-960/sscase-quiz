"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import * as XLSX from "xlsx";
import { supabase, QuizRecord, QuestionItem } from "@/lib/supabase";
import {
  checkAdminSession,
  logoutAdmin,
  createQuizAction,
  toggleQuizActiveAction,
  toggleQuizRetakesAction,
  toggleQuizExplanationAction,
  deleteQuizAction,
} from "../actions";
import {
  BookOpen,
  Plus,
  Trash2,
  Radio,
  Upload,
  CheckCircle2,
  FileJson,
  FileSpreadsheet,
  Download,
  Copy,
  Check,
  LogOut,
  Eye,
  ChevronDown,
  ChevronUp,
  Power,
  LayoutList,
  RotateCcw,
  Lightbulb,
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

export default function AdminCommandCenter() {
  const router = useRouter();
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<"manage" | "create">("manage");

  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);
  const [attemptCounts, setAttemptCounts] = useState<Record<string, number>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [adminCode, setAdminCode] = useState("monitor2026");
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
  const [allowRetakes, setAllowRetakes] = useState(true);
  const [allowExplanation, setAllowExplanation] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loadQuizzesAndCounts = async () => {
    const [{ data: qData }, { data: aData }] = await Promise.all([
      supabase.from("quizzes").select("*").order("created_at", { ascending: false }),
      supabase.from("attempts").select("quiz_id"),
    ]);

    if (qData) setQuizzes(qData as QuizRecord[]);
    if (aData) {
      const counts: Record<string, number> = {};
      aData.forEach((row: { quiz_id: string }) => {
        counts[row.quiz_id] = (counts[row.quiz_id] || 0) + 1;
      });
      setAttemptCounts(counts);
    }
  };

  useEffect(() => {
    async function verifyAdmin() {
      const isAdmin = await checkAdminSession();
      if (!isAdmin) {
        router.replace("/");
        return;
      }
      await loadQuizzesAndCounts();
      setLoadingAuth(false);
    }
    verifyAdmin();
  }, [router]);

  const handleToggleActive = async (quiz: QuizRecord) => {
    const nextState = !quiz.is_active;
    setQuizzes((prev) => prev.map((q) => (q.id === quiz.id ? { ...q, is_active: nextState } : q)));
    const res = await toggleQuizActiveAction(quiz.id, nextState);
    if (!res.ok) {
      alert(res.error || "Failed to update quiz status.");
      await loadQuizzesAndCounts();
    }
  };

  const handleToggleRetakes = async (quiz: QuizRecord) => {
    const nextRetake = !quiz.settings.allowRetakes;
    setQuizzes((prev) =>
      prev.map((q) =>
        q.id === quiz.id ? { ...q, settings: { ...q.settings, allowRetakes: nextRetake } } : q
      )
    );
    const res = await toggleQuizRetakesAction(quiz.id, quiz.settings, nextRetake);
    if (!res.ok) {
      alert(res.error || "Failed to update retake setting.");
      await loadQuizzesAndCounts();
    }
  };

  const handleToggleExplanation = async (quiz: QuizRecord) => {
    const nextExp = !quiz.settings.allowExplanation;
    setQuizzes((prev) =>
      prev.map((q) =>
        q.id === quiz.id ? { ...q, settings: { ...q.settings, allowExplanation: nextExp } } : q
      )
    );
    const res = await toggleQuizExplanationAction(quiz.id, quiz.settings, nextExp);
    if (!res.ok) {
      alert(res.error || "Failed to update explanation setting.");
      await loadQuizzesAndCounts();
    }
  };

  const handleDeleteQuiz = async (quiz: QuizRecord) => {
    const confirmed = window.confirm(
      `Delete "${quiz.title}" permanently? All student attempts and scores for this quiz will also be deleted.`
    );
    if (!confirmed) return;

    setDeletingId(quiz.id);
    const res = await deleteQuizAction(quiz.id);
    setDeletingId(null);

    if (!res.ok) {
      alert("Failed to delete quiz: " + (res.error || "Unknown error"));
      return;
    }
    setQuizzes((prev) => prev.filter((q) => q.id !== quiz.id));
  };

  const normalizeAnswer = (raw: string, options: string[]) => {
    const trimmed = raw.trim();
    const letterIndex: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
    const idx = letterIndex[trimmed.toUpperCase()];
    if (idx !== undefined && options[idx]) return options[idx];
    return trimmed;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setParseError("");

    const isJson = file.name.toLowerCase().endsWith(".json");

    if (isJson) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const raw = JSON.parse(String(evt.target?.result || "[]"));
          const list = Array.isArray(raw) ? raw : raw.questions;
          if (!Array.isArray(list)) throw new Error("JSON must be an array of question objects.");

          const parsed: QuestionItem[] = [];
          for (const item of list) {
            const qText = String(item.question || "").trim();
            const opts = Array.isArray(item.options)
              ? item.options.map((o: unknown) => String(o).trim()).filter(Boolean)
              : [item.optionA, item.optionB, item.optionC, item.optionD]
                  .map((o) => (o !== undefined ? String(o).trim() : ""))
                  .filter(Boolean);
            const rawAns = String(item.correctAnswer ?? item.answer ?? "").trim();
            const rawExp = item.explanation ?? item.note ?? item.notes;

            if (!qText || opts.length < 2 || !rawAns) continue;
            parsed.push({
              question: qText,
              options: opts,
              correctAnswer: normalizeAnswer(rawAns, opts),
              explanation:
                rawExp !== undefined && rawExp !== null && String(rawExp).trim() !== ""
                  ? String(rawExp).trim()
                  : undefined,
            });
          }

          if (parsed.length === 0) throw new Error("No valid questions found in JSON file.");
          setQuestions(parsed);
          setQuestionCount(Math.min(30, parsed.length));
        } catch (err: unknown) {
          setQuestions([]);
          setParseError(err instanceof Error ? err.message : "Invalid JSON file.");
        }
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const buffer = evt.target?.result;
          const workbook = XLSX.read(buffer, { type: "array" });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });

          const parsed: QuestionItem[] = [];
          for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row || !row[0]) continue;

            const qText = String(row[0]).trim();
            const opts = [row[1], row[2], row[3], row[4]]
              .map((cell) => (cell !== undefined && cell !== null ? String(cell).trim() : ""))
              .filter(Boolean);
            const rawCorrect = row[5] !== undefined && row[5] !== null ? String(row[5]).trim() : "";
            const explanation = row[6] !== undefined && row[6] !== null ? String(row[6]).trim() : undefined;

            if (opts.length < 2 || !rawCorrect) continue;
            parsed.push({
              question: qText,
              options: opts,
              correctAnswer: normalizeAnswer(rawCorrect, opts),
              explanation: explanation || undefined,
            });
          }

          if (parsed.length === 0) throw new Error("No valid rows found in spreadsheet.");
          setQuestions(parsed);
          setQuestionCount(Math.min(30, parsed.length));
        } catch (err: unknown) {
          setQuestions([]);
          setParseError(err instanceof Error ? err.message : "Failed to parse spreadsheet.");
        }
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const downloadTemplate = (type: "json" | "xlsx") => {
    if (type === "json") {
      const blob = new Blob([JSON.stringify(SAMPLE_JSON, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "quiz_template.json";
      a.click();
      URL.revokeObjectURL(url);
    } else {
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
    if (questions.length === 0) {
      setParseError("Please upload a valid JSON, Excel, or CSV question file.");
      return;
    }
    if (!title.trim()) {
      setParseError("Please enter a Quiz Title.");
      return;
    }

    setPublishing(true);
    setParseError("");

    const res = await createQuizAction({
      title: title.trim(),
      course_code: courseCode.trim().toUpperCase(),
      admin_code: adminCode.trim() || "monitor2026",
      questions,
      settings: {
        questionCount: Math.min(Math.max(1, questionCount), questions.length),
        shuffleQuestions,
        shuffleOptions,
        oneAtATime,
        timerMinutes: Math.max(0, timerMinutes),
        showReviewAfterSubmit,
        trackTabSwitches,
        allowRetakes,
        allowExplanation,
      },
    });

    setPublishing(false);
    if (!res.ok) {
      setParseError(res.error || "Failed to publish quiz.");
      return;
    }

    setTitle("");
    setCourseCode("");
    setQuestions([]);
    setFileName("");
    await loadQuizzesAndCounts();
    setActiveTab("manage");
  };

  const copyQuizLink = (quizId: string) => {
    const url = `${window.location.origin}/quiz/${quizId}`;
    navigator.clipboard.writeText(url);
    setCopiedId(quizId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleLogout = async () => {
    await logoutAdmin();
    router.replace("/");
  };

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Verifying faculty access...
      </div>
    );
  }

  const notesCount = questions.filter((q) => Boolean(q.explanation)).length;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-900 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight">Quiz @ Case</span>
              <span className="ml-2 text-[11px] font-semibold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded">
                Admin Console
              </span>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300 bg-white px-3 py-2 rounded-lg flex items-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Assessment Management</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              All quizzes and student records persist indefinitely until deleted.
            </p>
          </div>

          <div className="flex bg-white p-1 rounded-xl border border-slate-200 self-start">
            <button
              onClick={() => setActiveTab("manage")}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition ${
                activeTab === "manage"
                  ? "bg-blue-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" /> All Quizzes ({quizzes.length})
            </button>
            <button
              onClick={() => setActiveTab("create")}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition ${ activeTab === "create" ? "bg-blue-900 text-white" : "text-slate-600 hover:text-slate-900" }`} > <Plus className="w-3.5 h-3.5" /> Create New Quiz </button> </div> </div>  {activeTab === "manage" ? ( <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden"> {quizzes.length === 0 ? ( <div className="p-14 text-center space-y-3"> <p className="text-slate-600 font-medium text-sm">No quizzes created yet.</p> <button onClick={() => setActiveTab("create")} className="bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5" > <Plus className="w-4 h-4" /> Create Your First Quiz </button> </div> ) : ( <div className="overflow-x-auto"> <table className="w-full text-left text-xs"> <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200"> <tr> <th className="py-3.5 px-4">Course &amp; Quiz Title</th> <th className="py-3.5 px-4">Pool / Exam</th> <th className="py-3.5 px-4">Attempts</th> <th className="py-3.5 px-4">Access, Retakes &amp; Notes</th> <th className="py-3.5 px-4 text-right">Controls</th> </tr> </thead> <tbody className="divide-y divide-slate-100"> {quizzes.map((q) => ( <tr key={q.id} className="hover:bg-slate-50/70 transition"> <td className="py-4 px-4"> <div className="flex items-center gap-2"> {q.course_code && ( <span className="font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded text-[11px]"> {q.course_code} </span> )} <span className="font-bold text-slate-900 text-sm">{q.title}</span> </div> <div className="text-[11px] text-slate-400 mt-1"> Created {new Date(q.created_at).toLocaleDateString()} • Invigilator Passcode:{" "} <span className="font-mono text-slate-600">{q.admin_code}</span> </div> </td>  <td className="py-4 px-4 text-slate-600 tabular-nums"> {q.settings.questionCount} of {q.questions.length} Qs <div className="text-[11px] text-slate-400"> {q.settings.timerMinutes > 0 ? `${q.settings.timerMinutes} mins` : "Untimed"}
                          </div>
                        </td>

                        <td className="py-4 px-4 font-bold text-slate-900 text-sm tabular-nums">
                          {attemptCounts[q.id] || 0}
                        </td>

                        <td className="py-4 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              onClick={() => handleToggleActive(q)}
                              title="Click to toggle Open / Closed"
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${
                                q.is_active
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                  : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              {q.is_active ? "Open" : "Closed"}
                            </button>

                            <button
                              onClick={() => handleToggleRetakes(q)}
                              title="Click to allow or disallow student retakes"
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${
                                q.settings.allowRetakes
                                  ? "bg-blue-50 text-blue-900 border-blue-200 hover:bg-blue-100"
                                  : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              {q.settings.allowRetakes ? "Retakes: On" : "Retakes: Off"}
                            </button>

                            <button
                              onClick={() => handleToggleExplanation(q)}
                              title="Click to allow or hide split-panel explanations during exam"
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border transition ${ q.settings.allowExplanation ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100" : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100" }`} > <Lightbulb className="w-3 h-3" /> {q.settings.allowExplanation ? "Notes: On" : "Notes: Off"} </button> </div> </td>  <td className="py-4 px-4"> <div className="flex items-center justify-end gap-2"> <button onClick={() => copyQuizLink(q.id)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium flex items-center gap-1 transition" > {copiedId === q.id ? ( <> <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied </> ) : ( <> <Copy className="w-3.5 h-3.5" /> Link </> )} </button>  <Link href={`/admin/${q.id}`}
                              className="px-3 py-1.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-semibold flex items-center gap-1.5 transition"
                            >
                              <Radio className="w-3.5 h-3.5" /> Live Monitor
                            </Link>

                            <button
                              onClick={() => handleDeleteQuiz(q)}
                              disabled={deletingId === q.id}
                              title="Delete Quiz Permanently"
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-40 transition"
                            >
                              <Trash2 className="w-4 h-4" />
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
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base text-slate-900">1. Import Question Bank</h2>
                  <span className="text-xs text-slate-500">JSON, Excel (.xlsx), or CSV</span>
                </div>

                <label className="group flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-blue-900 bg-slate-50/70 hover:bg-blue-50/30 rounded-xl p-8 cursor-pointer transition">
                  <div className="w-11 h-11 rounded-full bg-white border border-slate-200 flex items-center justify-center mb-3">
                    <Upload className="w-5 h-5 text-blue-900" />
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
                        {showPreview ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    </div>

                    {showPreview && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 max-h-60 overflow-y-auto text-xs">
                        {questions.slice(0, 5).map((q, idx) => (
                          <div key={idx} className="border-b border-slate-200 pb-2.5 last:border-none last:pb-0">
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
                  <h3 className="font-bold text-sm text-slate-900">Accepted File Formats &amp; Templates</h3>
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
                        {copiedSample ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedSample ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Supports &quot;explanation&quot; or &quot;note&quot; key per question.</span>
                      <button
                        type="button"
                        onClick={() => downloadTemplate("json")}
                        className="text-blue-900 font-semibold hover:underline flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Download .json
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left text-xs">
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
                            <td className="p-2.5">LIFO structure?</td>
                            <td className="p-2.5">Queue | Stack | List | Tree</td>
                            <td className="p-2.5 font-semibold text-emerald-700">Stack</td>
                            <td className="p-2.5 text-slate-500">Pushes/pops from top</td>
                          </tr>
                          <tr>
                            <td className="p-2.5">Binary search?</td>
                            <td className="p-2.5">O(1) | O(log n) | O(n) | O(n²)</td>
                            <td className="p-2.5 font-semibold text-emerald-700">B</td>
                            <td className="p-2.5 text-slate-500">Halves space each step</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Header row 1 is skipped automatically.</span>
                      <button
                        type="button"
                        onClick={() => downloadTemplate("xlsx")}
                        className="text-blue-900 font-semibold hover:underline flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Download .xlsx
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <h2 className="font-bold text-base text-slate-900">2. Assessment Configuration</h2>

                <div className="space-y-3.5">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Course Code</label>
                      <input
                        placeholder="CS-301"
                        value={courseCode}
                        onChange={(e) => setCourseCode(e.target.value)}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm uppercase"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Quiz Title <span className="text-rose-600">*</span>
                      </label>
                      <input
                        placeholder="Midterm Exam — Section A"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      TA / Invigilator Passcode (For Shared Monitor Link)
                    </label>
                    <input
                      value={adminCode}
                      onChange={(e) => setAdminCode(e.target.value)}
                      className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Questions / Student
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={questions.length || 500}
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Timer (Mins, 0=Off)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={timerMinutes}
                        onChange={(e) => setTimerMinutes(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  {[
                    { label: "One question at a time (Focus Mode)", state: oneAtATime, setter: setOneAtATime },
                    { label: "Randomize question order per student", state: shuffleQuestions, setter: setShuffleQuestions },
                    { label: "Randomize A/B/C/D option order", state: shuffleOptions, setter: setShuffleOptions },
                    { label: "Detect browser tab switches", state: trackTabSwitches, setter: setTrackTabSwitches },
                    { label: "Show answer key review on submit", state: showReviewAfterSubmit, setter: setShowReviewAfterSubmit },
                    { label: "Allow students to retake quiz", state: allowRetakes, setter: setAllowRetakes },
                    {
                      label: "Allow question explanations (Split-panel from Notes)",
                      state: allowExplanation,
                      setter: setAllowExplanation,
                    },
                  ].map((rule, idx) => (
                    <label
                      key={idx}
                      className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl cursor-pointer text-xs"
                    >
                      <span className="text-slate-700 font-medium">{rule.label}</span>
                      <input
                        type="checkbox"
                        checked={rule.state}
                        onChange={(e) => rule.setter(e.target.checked)}
                        className="accent-blue-900 w-4 h-4"
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handlePublishQuiz}
                  disabled={publishing || questions.length === 0}
                  className="w-full bg-blue-900 hover:bg-blue-800 disabled:opacity-40 text-white font-semibold py-3 rounded-xl text-sm transition"
                >
                  {publishing ? "Publishing Assessment..." : "Publish to Student Portal"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}