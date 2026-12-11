"use client";

import { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { supabase, QuestionItem } from "@/lib/supabase";
import { verifyCreatorPasscode } from "./actions";
import {
  Upload,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Settings2,
  Lock,
  FileJson,
  FileSpreadsheet,
  Download,
  Sparkles,
  ShieldCheck,
  Eye,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

const SAMPLE_JSON = [
  {
    question: "Which data structure operates on a Last-In, First-Out (LIFO) principle?",
    options: ["Queue", "Stack", "Linked List", "Hash Table"],
    correctAnswer: "Stack",
    explanation: "A Stack pushes and pops elements from the same end (top), enforcing LIFO order.",
  },
  {
    question: "What is the worst-case time complexity of Binary Search?",
    options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
    correctAnswer: "O(log n)",
    explanation: "Binary search halves the search space on each comparison.",
  },
];

export default function CreateQuizStudio() {
  // Creator Gate State
  const [unlocked, setUnlocked] = useState(false);
  const [creatorPass, setCreatorPass] = useState("");
  const [authError, setAuthError] = useState("");
  const [verifying, setVerifying] = useState(false);

  // Origin URL (hydrated safely on client)
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
    if (sessionStorage.getItem("quiz_studio_unlocked") === "1") {
      setUnlocked(true);
    }
  }, []);

  // Quiz Builder State
  const [title, setTitle] = useState("Midterm Assessment — Section A");
  const [adminCode, setAdminCode] = useState("monitor2026");
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState("");
  const [showPreview, setShowPreview] = useState(false);

  // Format Guide Tab State
  const [formatTab, setFormatTab] = useState<"json" | "excel">("json");
  const [copiedSample, setCopiedSample] = useState(false);

  // Quiz Settings
  const [questionCount, setQuestionCount] = useState<number>(30);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [oneAtATime, setOneAtATime] = useState(true);
  const [timerMinutes, setTimerMinutes] = useState<number>(20);
  const [showReviewAfterSubmit, setShowReviewAfterSubmit] = useState(true);
  const [trackTabSwitches, setTrackTabSwitches] = useState(true);

  // Publish State
  const [publishing, setPublishing] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifying(true);
    setAuthError("");
    const res = await verifyCreatorPasscode(creatorPass);
    setVerifying(false);
    if (!res.ok) {
      setAuthError(res.error || "Access denied.");
      return;
    }
    sessionStorage.setItem("quiz_studio_unlocked", "1");
    setUnlocked(true);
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
    setCreatedId(null);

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

            if (!qText || opts.length < 2 || !rawAns) continue;
            parsed.push({
              question: qText,
              options: opts,
              correctAnswer: normalizeAnswer(rawAns, opts),
              explanation: item.explanation ? String(item.explanation).trim() : undefined,
            });
          }

          if (parsed.length === 0) throw new Error("No valid questions found in JSON file.");
          setQuestions(parsed);
          setQuestionCount(Math.min(30, parsed.length));
        } catch (err: unknown) {
          setQuestions([]);
          setParseError(err instanceof Error ? err.message : "Invalid JSON format.");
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

          if (parsed.length === 0) throw new Error("No valid rows found. Check column order.");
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
        ["Question", "Option A", "Option B", "Option C", "Option D", "Correct Answer", "Explanation (Optional)"],
        [
          "Which data structure operates on a LIFO principle?",
          "Queue",
          "Stack",
          "Linked List",
          "Hash Table",
          "Stack",
          "Stacks push and pop from the top.",
        ],
        [
          "What is the worst-case time complexity of Binary Search?",
          "O(1)",
          "O(log n)",
          "O(n)",
          "O(n log n)",
          "B",
          "Halves the search space on each step.",
        ],
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Questions");
      XLSX.writeFile(wb, "quiz_template.xlsx");
    }
  };

  const handlePublish = async () => {
    if (questions.length === 0) return;
    if (!title.trim() || !adminCode.trim()) {
      setParseError("Quiz Title and Live Monitor Passcode are required.");
      return;
    }

    setPublishing(true);
    const { data, error } = await supabase
      .from("quizzes")
      .insert({
        title: title.trim(),
        admin_code: adminCode.trim(),
        questions,
        settings: {
          questionCount: Math.min(Math.max(1, questionCount), questions.length),
          shuffleQuestions,
          shuffleOptions,
          oneAtATime,
          timerMinutes: Math.max(0, timerMinutes),
          showReviewAfterSubmit,
          trackTabSwitches,
        },
      })
      .select("id")
      .single();

    setPublishing(false);
    if (error) {
      setParseError("Database error: " + error.message);
      return;
    }
    setCreatedId(data.id);
  };

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // 1. CREATOR PASSCODE GATE
  if (!unlocked) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/25 via-zinc-950 to-zinc-950 pointer-events-none" />
        <form
          onSubmit={handleUnlock}
          className="relative w-full max-w-md bg-zinc-900/80 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-8 shadow-2xl space-y-6"
        >
          <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Quiz Studio Access</h1>
            <p className="text-zinc-400 text-sm mt-1">
              Enter the authorized Creator Passcode to upload question banks and launch live assessments.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Creator Passcode
            </label>
            <input
              type="password"
              required
              autoFocus
              placeholder="••••••••••••"
              value={creatorPass}
              onChange={(e) => setCreatorPass(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl px-4 py-3 text-sm transition"
            />
            {authError && <p className="text-xs text-rose-400 pt-1">{authError}</p>}
          </div>

          <button
            type="submit"
            disabled={verifying || !creatorPass}
            className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition shadow-lg shadow-indigo-600/20"
          >
            {verifying ? "Verifying..." : "Unlock Studio"}
          </button>
        </form>
      </main>
    );
  }

  const studentUrl = createdId ? `${origin}/quiz/${createdId}` : "";
  const adminUrl = createdId ? `${origin}/admin/${createdId}` : "";

  // 2. MAIN STUDIO DASHBOARD
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 py-10 px-4 relative">
      <div className="absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/20 via-zinc-950/0 to-transparent pointer-events-none" />

      <div className="relative max-w-5xl mx-auto space-y-8">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-6">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-3 py-1 rounded-full mb-2">
              <Sparkles className="w-3.5 h-3.5" /> Serverless Live Assessment Engine
            </div>
            <h1 className="text-3xl font-bold tracking-tight">Live Quiz Studio</h1>
            <p className="text-zinc-400 text-sm mt-1">
              Import up to 500+ questions via JSON or Excel/CSV. Quizzes & student logs auto-purge after 5 days.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400 bg-zinc-900/80 border border-zinc-800 px-3.5 py-2 rounded-xl self-start">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Creator Verified
          </div>
        </div>

        {/* Two-Column Builder Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 Cols: Upload & Format Spec */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-zinc-900/70 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-base">1. Upload Question Bank</h2>
                <span className="text-xs text-zinc-500">Supports .JSON, .XLSX, .CSV</span>
              </div>

              <label className="group flex flex-col items-center justify-center border-2 border-dashed border-zinc-800 hover:border-indigo-500/70 bg-zinc-950/60 hover:bg-indigo-950/10 rounded-xl p-8 cursor-pointer transition">
                <div className="w-12 h-12 rounded-full bg-zinc-900 group-hover:bg-indigo-500/20 border border-zinc-800 group-hover:border-indigo-500/40 flex items-center justify-center mb-3 transition">
                  <Upload className="w-5 h-5 text-indigo-400" />
                </div>
                <span className="font-medium text-sm text-zinc-200">
                  {fileName ? fileName : "Drop or browse your question file"}
                </span>
                <span className="text-xs text-zinc-500 mt-1">
                  Up to 500+ MCQs • Supports exact text or A/B/C/D answer keys
                </span>
                <input
                  type="file"
                  accept=".json,.xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              {parseError && (
                <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-800/60 px-4 py-3 rounded-xl">
                  {parseError}
                </div>
              )}

              {questions.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between bg-emerald-950/30 border border-emerald-800/50 px-4 py-3 rounded-xl">
                    <div className="flex items-center gap-2 text-emerald-400 text-sm font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{questions.length} questions validated & ready</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPreview(!showPreview)}
                      className="text-xs text-emerald-300 hover:underline flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showPreview ? "Hide" : "Preview"}
                      {showPreview ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  </div>

                  {showPreview && (
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3 max-h-64 overflow-y-auto text-xs">
                      {questions.slice(0, 5).map((q, idx) => (
                        <div key={idx} className="border-b border-zinc-800/80 pb-2.5 last:border-none last:pb-0">
                          <p className="font-medium text-zinc-200">
                            {idx + 1}. {q.question}
                          </p>
                          <p className="text-emerald-400 mt-1">Answer: {q.correctAnswer}</p>
                        </div>
                      ))}
                      {questions.length > 5 && (
                        <p className="text-zinc-500 italic">...and {questions.length - 5} more questions</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Interactive Format Specification Box */}
            <div className="bg-zinc-900/70 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-sm text-zinc-200">Required File Structure & Templates</h3>
                <div className="flex bg-zinc-950 p-1 rounded-lg border border-zinc-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setFormatTab("json")}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition ${
                      formatTab === "json" ? "bg-indigo-600 text-white font-medium" : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <FileJson className="w-3.5 h-3.5" /> JSON Format
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormatTab("excel")}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition ${
                      formatTab === "excel" ? "bg-indigo-600 text-white font-medium" : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Excel / CSV
                  </button>
                </div>
              </div>

              {formatTab === "json" ? (
                <div className="space-y-3">
                  <div className="relative">
                    <pre className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-xs text-zinc-300 overflow-x-auto leading-relaxed">
                      {JSON.stringify(SAMPLE_JSON, null, 2)}
                    </pre>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(JSON.stringify(SAMPLE_JSON, null, 2));
                        setCopiedSample(true);
                        setTimeout(() => setCopiedSample(false), 2000);
                      }}
                      className="absolute top-3 right-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1"
                    >
                      {copiedSample ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedSample ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>
                      Tip: <code className="text-indigo-300">explanation</code> is optional;{" "}
                      <code className="text-indigo-300">correctAnswer</code> accepts exact text or{" "}
                      <code className="text-indigo-300">&quot;A&quot;-&quot;D&quot;</code>.
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadTemplate("json")}
                      className="text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 shrink-0 ml-2"
                    >
                      <Download className="w-3.5 h-3.5" /> Sample .json
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="overflow-x-auto border border-zinc-800 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-950 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="p-2.5">Col A: Question</th>
                          <th className="p-2.5">Col B–E: Options</th>
                          <th className="p-2.5">Col F: Answer</th>
                          <th className="p-2.5">Col G: Note</th>
                        </tr>
                      </thead>
                      <tbody className="bg-zinc-950/40 divide-y divide-zinc-800/60 text-zinc-300">
                        <tr>
                          <td className="p-2.5">LIFO structure?</td>
                          <td className="p-2.5">Queue | Stack | List | Tree</td>
                          <td className="p-2.5 text-emerald-400">Stack</td>
                          <td className="p-2.5 text-zinc-500">Optional</td>
                        </tr>
                        <tr>
                          <td className="p-2.5">Binary search complexity?</td>
                          <td className="p-2.5">O(1) | O(log n) | O(n) | O(n²)</td>
                          <td className="p-2.5 text-emerald-400">B</td>
                          <td className="p-2.5 text-zinc-500">Optional</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Row 1 is treated as headers and skipped automatically.</span>
                    <button
                      type="button"
                      onClick={() => downloadTemplate("xlsx")}
                      className="text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 shrink-0 ml-2"
                    >
                      <Download className="w-3.5 h-3.5" /> Sample .xlsx
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right 5 Cols: Rules & Launch */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-zinc-900/70 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-6 space-y-5">
              <div className="flex items-center gap-2 font-semibold text-base">
                <Settings2 className="w-4 h-4 text-indigo-400" />
                2. Exam Rules & Security
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Quiz Title</label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Live Monitor Passcode (For Results Page)</label>
                  <input
                    value={adminCode}
                    onChange={(e) => setAdminCode(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Questions / Student
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={questions.length || 500}
                      value={questionCount}
                      onChange={(e) => setQuestionCount(Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Timer (Mins, 0=Off)</label>
                    <input
                      type="number"
                      min={0}
                      value={timerMinutes}
                      onChange={(e) => setTimerMinutes(Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                {[
                  { label: "One question at a time (Focus Mode)", state: oneAtATime, setter: setOneAtATime },
                  { label: "Randomize question order per student", state: shuffleQuestions, setter: setShuffleQuestions },
                  { label: "Randomize A/B/C/D option order", state: shuffleOptions, setter: setShuffleOptions },
                  { label: "Detect tab switches (Live Anti-Cheat)", state: trackTabSwitches, setter: setTrackTabSwitches },
                  { label: "Show answer key review after submit", state: showReviewAfterSubmit, setter: setShowReviewAfterSubmit },
                ].map((opt, idx) => (
                  <label
                    key={idx}
                    className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800/80 hover:border-zinc-700 px-3.5 py-2.5 rounded-xl cursor-pointer text-xs transition"
                  >
                    <span className="text-zinc-300">{opt.label}</span>
                    <input
                      type="checkbox"
                      checked={opt.state}
                      onChange={(e) => opt.setter(e.target.checked)}
                      className="accent-indigo-500 w-4 h-4 rounded"
                    />
                  </label>
                ))}
              </div>

              <button
                type="button"
                onClick={handlePublish}
                disabled={publishing || questions.length === 0}
                className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold py-3.5 rounded-xl transition shadow-lg shadow-indigo-600/20"
              >
                {publishing ? "Deploying Live Quiz..." : "Launch Live Quiz"}
              </button>
            </div>

            {/* Shareable Links Card */}
            {createdId && (
              <div className="bg-emerald-950/25 border border-emerald-700/50 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4" /> Quiz Published (Active for 5 Days)
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-400">Student Exam Link</span>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={studentUrl}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-300"
                    />
                    <button
                      onClick={() => copyText(studentUrl, "student")}
                      className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-xs flex items-center gap-1"
                    >
                      {copiedKey === "student" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === "student" ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-400">
                    Live Monitor Link (Passcode: {adminCode})
                  </span>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={adminUrl}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-300"
                    />
                    <button
                      onClick={() => copyText(adminUrl, "admin")}
                      className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-xs flex items-center gap-1"
                    >
                      {copiedKey === "admin" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === "admin" ? "Copied" : "Copy"}
                    </button>
                    <a
                      href={adminUrl}
                      target="_blank"
                      className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-xs flex items-center gap-1 font-medium"
                    >
                      Open <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}