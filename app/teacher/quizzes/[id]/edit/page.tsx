"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import * as XLSX from "xlsx";
import { QuestionItem, QuizRecord, QuizSettings, supabase } from "@/lib/supabase";
import { getQuizForEditAction, updateQuizFullAction } from "@/app/actions";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Copy,
  Lightbulb,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";

function toLocalDatetimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function GoogleFormsQuizEditorInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState("");
  const [quiz, setQuiz] = useState<QuizRecord | null>(null);

  const [title, setTitle] = useState("");
  const [adminCode, setAdminCode] = useState("monitor2026");
  const [isActive, setIsActive] = useState(true);
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [settings, setSettings] = useState<QuizSettings>({
    questionCount: 10,
    shuffleQuestions: true,
    shuffleOptions: true,
    oneAtATime: true,
    timerMinutes: 20,
    showReviewAfterSubmit: true,
    trackTabSwitches: true,
    allowRetakes: true,
    allowResume: true,
    allowExplanation: false,
    fullscreenBlurShield: true,
  });

  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [invalidIndices, setInvalidIndices] = useState<number[]>([]);

  useEffect(() => {
    async function init() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const token = session?.access_token || "";
      setAccessToken(token);

      const res = await getQuizForEditAction(token, id);
      if (!res.ok || !res.quiz) {
        router.replace("/teacher");
        return;
      }

      const qz = res.quiz;
      setQuiz(qz);
      setTitle(qz.title);
      setAdminCode(qz.admin_code || "monitor2026");
      setIsActive(Boolean(qz.is_active));
      setOpensAt(toLocalDatetimeInput(qz.opens_at));
      setClosesAt(toLocalDatetimeInput(qz.closes_at));
      setQuestions(
        Array.isArray(qz.questions)
          ? qz.questions.map((item) => ({
              question: item.question || "",
              options: Array.isArray(item.options) ? [...item.options] : ["", ""],
              correctAnswer: item.correctAnswer || "",
              explanation: item.explanation || "",
            }))
          : []
      );
      setSettings({
        questionCount: qz.settings?.questionCount ?? 10,
        shuffleQuestions: Boolean(qz.settings?.shuffleQuestions),
        shuffleOptions: Boolean(qz.settings?.shuffleOptions),
        oneAtATime: Boolean(qz.settings?.oneAtATime),
        timerMinutes: Number(qz.settings?.timerMinutes ?? 0),
        showReviewAfterSubmit: Boolean(qz.settings?.showReviewAfterSubmit),
        trackTabSwitches: Boolean(qz.settings?.trackTabSwitches),
        allowRetakes: Boolean(qz.settings?.allowRetakes),
        allowResume: qz.settings?.allowResume !== false,
        allowExplanation: Boolean(qz.settings?.allowExplanation),
        fullscreenBlurShield: qz.settings?.fullscreenBlurShield !== false,
      });
      setLoading(false);
    }

    if (id) init();
  }, [id, router]);

  const updateQuestionField = (qIdx: number, field: "question" | "explanation", value: string) => {
    setQuestions((prev) =>
      prev.map((item, idx) => (idx === qIdx ? { ...item, [field]: value } : item))
    );
  };

  const updateOptionText = (qIdx: number, optIdx: number, value: string) => {
    setQuestions((prev) =>
      prev.map((item, idx) => {
        if (idx !== qIdx) return item;
        const oldOptValue = item.options[optIdx];
        const nextOptions = item.options.map((o, i) => (i === optIdx ? value : o));
        const nextCorrect = item.correctAnswer === oldOptValue ? value : item.correctAnswer;
        return { ...item, options: nextOptions, correctAnswer: nextCorrect };
      })
    );
  };

  const selectCorrectOption = (qIdx: number, optionValue: string) => {
    setQuestions((prev) =>
      prev.map((item, idx) => (idx === qIdx ? { ...item, correctAnswer: optionValue } : item))
    );
  };

  const addOptionToQuestion = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((item, idx) => {
        if (idx !== qIdx || item.options.length >= 6) return item;
        return { ...item, options: [...item.options, `Option ${item.options.length + 1}`] };
      })
    );
  };

  const removeOptionFromQuestion = (qIdx: number, optIdx: number) => {
    setQuestions((prev) =>
      prev.map((item, idx) => {
        if (idx !== qIdx || item.options.length <= 2) return item;
        const removedVal = item.options[optIdx];
        const nextOptions = item.options.filter((_, i) => i !== optIdx);
        const nextCorrect =
          item.correctAnswer === removedVal ? nextOptions[0] || "" : item.correctAnswer;
        return { ...item, options: nextOptions, correctAnswer: nextCorrect };
      })
    );
  };

  const addNewQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        question: "",
        options: ["Option A", "Option B", "Option C", "Option D"],
        correctAnswer: "Option A",
        explanation: "",
      },
    ]);
  };

  const duplicateQuestion = (qIdx: number) => {
    setQuestions((prev) => {
      const target = prev[qIdx];
      if (!target) return prev;
      const copy: QuestionItem = {
        question: `${target.question} (Copy)`,
        options: [...target.options],
        correctAnswer: target.correctAnswer,
        explanation: target.explanation || "",
      };
      const next = [...prev];
      next.splice(qIdx + 1, 0, copy);
      return next;
    });
  };

  const moveQuestion = (qIdx: number, direction: -1 | 1) => {
    const targetIdx = qIdx + direction;
    if (targetIdx < 0 || targetIdx >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      [copy[qIdx], copy[targetIdx]] = [copy[targetIdx], copy[qIdx]];
      return copy;
    });
  };

  const deleteQuestion = (qIdx: number) => {
    if (questions.length <= 1) {
      setBanner({ type: "err", text: "A quiz must contain at least 1 question." });
      return;
    }
    setQuestions((prev) => prev.filter((_, idx) => idx !== qIdx));
  };

  const handleAppendFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    const normalizeAnswer = (raw: string, opts: string[]) => {
      const trimmed = raw.trim();
      const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 };
      const idx = map[trimmed.toUpperCase()];
      if (idx !== undefined && opts[idx]) return opts[idx];
      return trimmed;
    };

    const isJson = file.name.toLowerCase().endsWith(".json");
    if (isJson) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const raw = JSON.parse(String(evt.target?.result || "[]"));
          const list = Array.isArray(raw) ? raw : raw.questions;
          if (!Array.isArray(list)) throw new Error("Invalid JSON array.");
          const added: QuestionItem[] = [];
          for (const item of list) {
            const qText = String(item.question || "").trim();
            const opts = Array.isArray(item.options)
              ? item.options.map((o: unknown) => String(o).trim()).filter(Boolean)
              : [];
            const ans = String(item.correctAnswer ?? item.answer ?? "").trim();
            const exp = item.explanation ?? item.note ?? item.notes;
            if (!qText || opts.length < 2 || !ans) continue;
            added.push({
              question: qText,
              options: opts,
              correctAnswer: normalizeAnswer(ans, opts),
              explanation: exp ? String(exp).trim() : "",
            });
          }
          if (added.length === 0) throw new Error("No valid questions found in JSON.");
          setQuestions((prev) => [...prev, ...added]);
          setBanner({ type: "ok", text: `Appended ${added.length} questions from ${file.name}.` });
        } catch (err: unknown) {
          setBanner({
            type: "err",
            text: err instanceof Error ? err.message : "Failed to parse JSON.",
          });
        }
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const wb = XLSX.read(evt.target?.result, { type: "array" });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
          const added: QuestionItem[] = [];
          for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || !r[0]) continue;
            const qText = String(r[0]).trim();
            const col1 = r[1] !== undefined && r[1] !== null ? String(r[1]).trim() : "";

            if (col1.includes("|")) {
              const opts = col1
                .split("|")
                .map((o) => o.trim())
                .filter(Boolean);
              const rawAns = r[2] !== undefined && r[2] !== null ? String(r[2]).trim() : "";
              const exp = r[3] !== undefined && r[3] !== null ? String(r[3]).trim() : "";
              if (!qText || opts.length < 2 || !rawAns) continue;
              added.push({
                question: qText,
                options: opts,
                correctAnswer: normalizeAnswer(rawAns, opts),
                explanation: exp,
              });
              continue;
            }

            const opts = [r[1], r[2], r[3], r[4]]
              .map((c) => (c !== undefined && c !== null ? String(c).trim() : ""))
              .filter(Boolean);
            const rawAns = r[5] !== undefined && r[5] !== null ? String(r[5]).trim() : "";
            const exp = r[6] !== undefined && r[6] !== null ? String(r[6]).trim() : "";
            if (!qText || opts.length < 2 || !rawAns) continue;
            added.push({
              question: qText,
              options: opts,
              correctAnswer: normalizeAnswer(rawAns, opts),
              explanation: exp,
            });
          }
          if (added.length === 0) throw new Error("No valid rows found in spreadsheet.");
          setQuestions((prev) => [...prev, ...added]);
          setBanner({ type: "ok", text: `Appended ${added.length} questions from ${file.name}.` });
        } catch (err: unknown) {
          setBanner({
            type: "err",
            text: err instanceof Error ? err.message : "Failed to parse spreadsheet.",
          });
        }
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const handleSaveAll = async () => {
    setBanner(null);
    setInvalidIndices([]);

    if (!title.trim()) {
      setBanner({ type: "err", text: "Quiz Title cannot be empty." });
      return;
    }

    const bad: number[] = [];
    const cleanedQuestions: QuestionItem[] = questions.map((q, idx) => {
      const cleanQ = q.question.trim();
      const cleanOpts = q.options.map((o) => o.trim()).filter(Boolean);
      const cleanAns = q.correctAnswer.trim();
      const cleanExp = q.explanation?.trim() || undefined;

      if (!cleanQ || cleanOpts.length < 2 || !cleanAns || !cleanOpts.includes(cleanAns)) {
        bad.push(idx);
      }

      return {
        question: cleanQ,
        options: cleanOpts,
        correctAnswer: cleanAns,
        explanation: cleanExp,
      };
    });

    if (bad.length > 0) {
      setInvalidIndices(bad);
      setBanner({
        type: "err",
        text: `Please fix incomplete fields or select a valid correct answer on Question ${bad
          .map((i) => i + 1)
          .join(", ")}.`,
      });
      return;
    }

    setSaving(true);
    const res = await updateQuizFullAction(accessToken, id, {
      title: title.trim(),
      admin_code: adminCode.trim() || "monitor2026",
      is_active: isActive,
      opens_at: opensAt ? new Date(opensAt).toISOString() : null,
      closes_at: closesAt ? new Date(closesAt).toISOString() : null,
      questions: cleanedQuestions,
      settings: {
        ...settings,
        questionCount: Math.min(Math.max(1, settings.questionCount), cleanedQuestions.length),
      },
    });
    setSaving(false);

    if (!res.ok) {
      setBanner({ type: "err", text: res.error || "Failed to save changes." });
      return;
    }

    setQuestions(cleanedQuestions);
    setBanner({ type: "ok", text: "All quiz changes and questions saved successfully." });
  };

  if (loading || !quiz) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Quiz Editor...
      </div>
    );
  }

  const backHref = quiz.subject_id ? `/teacher/subjects/${quiz.subject_id}` : "/teacher";

  return (
    <main className="min-h-screen bg-slate-100/80 text-slate-900 pb-20">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 px-3 py-1.5 rounded-lg shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </Link>
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 text-blue-950 shrink-0" />
              <span className="font-bold text-sm text-slate-900 truncate">
                {title || "Untitled Quiz"}
              </span>
              <span className="hidden sm:inline-block text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 px-2 py-0.5 rounded-full shrink-0">
                {questions.length} Qs
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className="bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white text-xs font-semibold px-5 py-2.5 rounded-xl flex items-center gap-1.5 shrink-0 transition"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-7 space-y-6">
        {banner && (
          <div
            className={`flex items-center justify-between text-xs px-4 py-3 rounded-xl border ${
              banner.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-700"
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {banner.type === "ok" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              {banner.text}
            </span>
            <button onClick={() => setBanner(null)} className="underline font-semibold ml-4">
              Dismiss
            </button>
          </div>
        )}

        <div className="bg-white border border-slate-200 border-t-8 border-t-blue-950 rounded-2xl p-6 shadow-2xs space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-8">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Assessment Title <span className="text-rose-600">*</span>
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter assessment title..."
                className="w-full text-xl font-bold text-slate-900 border-b-2 border-slate-200 focus:border-blue-950 focus:outline-none py-1.5 bg-transparent"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Monitor Passcode
              </label>
              <input
                value={adminCode}
                onChange={(e) => setAdminCode(e.target.value)}
                className="w-full border border-slate-300 focus:border-blue-950 focus:outline-none rounded-xl px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Questions / Student
              </label>
              <input
                type="number"
                min={1}
                max={questions.length || 500}
                value={settings.questionCount}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, questionCount: Number(e.target.value) }))
                }
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Timer (Mins, 0=Off)
              </label>
              <input
                type="number"
                min={0}
                value={settings.timerMinutes}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, timerMinutes: Number(e.target.value) }))
                }
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Opens At (Optional)</label>
              <input
                type="datetime-local"
                value={opensAt}
                onChange={(e) => setOpensAt(e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs"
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
                className="w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 text-xs">
            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Assessment Open</span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">One Question at a Time</span>
              <input
                type="checkbox"
                checked={settings.oneAtATime}
                onChange={(e) => setSettings((s) => ({ ...s, oneAtATime: e.target.checked }))}
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Shuffle Questions</span>
              <input
                type="checkbox"
                checked={settings.shuffleQuestions}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, shuffleQuestions: e.target.checked }))
                }
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Shuffle Options</span>
              <input
                type="checkbox"
                checked={settings.shuffleOptions}
                onChange={(e) => setSettings((s) => ({ ...s, shuffleOptions: e.target.checked }))}
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Allow Disconnect Resume</span>
              <input
                type="checkbox"
                checked={Boolean(settings.allowResume)}
                onChange={(e) => setSettings((s) => ({ ...s, allowResume: e.target.checked }))}
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Allow Retakes</span>
              <input
                type="checkbox"
                checked={settings.allowRetakes}
                onChange={(e) => setSettings((s) => ({ ...s, allowRetakes: e.target.checked }))}
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Track Tab Switches</span>
              <input
                type="checkbox"
                checked={settings.trackTabSwitches}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, trackTabSwitches: e.target.checked }))
                }
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-blue-50/70 border border-blue-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-blue-950">Fullscreen & Blur Shield</span>
              <input
                type="checkbox"
                checked={Boolean(settings.fullscreenBlurShield)}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, fullscreenBlurShield: e.target.checked }))
                }
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-slate-700">Review Key on Submit</span>
              <input
                type="checkbox"
                checked={settings.showReviewAfterSubmit}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, showReviewAfterSubmit: e.target.checked }))
                }
                className="accent-blue-950 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between bg-amber-50/70 border border-amber-200 px-3 py-2 rounded-xl cursor-pointer">
              <span className="font-medium text-amber-950">Split-Panel Explanations</span>
              <input
                type="checkbox"
                checked={Boolean(settings.allowExplanation)}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, allowExplanation: e.target.checked }))
                }
                className="accent-blue-950 w-4 h-4"
              />
            </label>
          </div>
        </div>

        <div className="space-y-4">
          {questions.map((q, qIdx) => {
            const isInvalid = invalidIndices.includes(qIdx);
            return (
              <div
                key={qIdx}
                className={`bg-white border rounded-2xl p-6 shadow-2xs space-y-4 transition ${
                  isInvalid
                    ? "border-rose-400 ring-2 ring-rose-100"
                    : "border-slate-200 focus-within:border-l-4 focus-within:border-l-blue-950"
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 shrink-0 mt-1">
                    Q{qIdx + 1}
                  </span>
                  <textarea
                    rows={2}
                    placeholder="Type your question here..."
                    value={q.question}
                    onChange={(e) => updateQuestionField(qIdx, "question", e.target.value)}
                    className="flex-1 bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-950 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900"
                  />
                </div>

                <div className="space-y-2 pl-0 sm:pl-11">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Options (Click circle to mark correct answer)
                  </div>

                  {q.options.map((opt, optIdx) => {
                    const isCorrect =
                      opt.trim() !== "" && q.correctAnswer.trim() === opt.trim();
                    const letter = String.fromCharCode(65 + optIdx);
                    return (
                      <div key={optIdx} className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => selectCorrectOption(qIdx, opt)}
                          title="Mark as Correct Answer"
                          className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                            isCorrect
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-slate-300 hover:border-blue-900 text-transparent"
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>

                        <span className="text-xs font-bold text-slate-400 w-4">{letter}.</span>

                        <input
                          type="text"
                          placeholder={`Option ${letter}`}
                          value={opt}
                          onChange={(e) => updateOptionText(qIdx, optIdx, e.target.value)}
                          className={`flex-1 border rounded-xl px-3 py-2 text-sm focus:outline-none transition ${
                            isCorrect
                              ? "bg-emerald-50/60 border-emerald-300 text-emerald-950 font-medium"
                              : "bg-white border-slate-200 focus:border-blue-950 text-slate-800"
                          }`}
                        />

                        {q.options.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeOptionFromQuestion(qIdx, optIdx)}
                            title="Remove Option"
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {q.options.length < 6 && (
                    <button
                      type="button"
                      onClick={() => addOptionToQuestion(qIdx)}
                      className="text-xs font-semibold text-blue-950 hover:underline inline-flex items-center gap-1 pt-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Option
                    </button>
                  )}
                </div>

                <div className="pl-0 sm:pl-11 pt-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 mb-1">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                    <span>Answer Explanation / Note (Optional)</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Explain why the correct answer is right (shown in split panel if enabled)..."
                    value={q.explanation || ""}
                    onChange={(e) => updateQuestionField(qIdx, "explanation", e.target.value)}
                    className="w-full bg-amber-50/40 focus:bg-white border border-amber-200/80 focus:border-amber-400 focus:outline-none rounded-xl px-3.5 py-2 text-xs text-slate-800"
                  />
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-3 border-t border-slate-100 text-xs">
                  <button
                    type="button"
                    onClick={() => moveQuestion(qIdx, -1)}
                    disabled={qIdx === 0}
                    title="Move Up"
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveQuestion(qIdx, 1)}
                    disabled={qIdx === questions.length - 1}
                    title="Move Down"
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateQuestion(qIdx)}
                    title="Duplicate Question"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteQuestion(qIdx)}
                    title="Delete Question"
                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={addNewQuestion}
              className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Add New Question
            </button>

            <label className="cursor-pointer bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" /> Append from CSV / Excel / JSON
              <input
                type="file"
                accept=".json,.xlsx,.xls,.csv"
                onChange={handleAppendFile}
                className="hidden"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className="bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-xs font-semibold px-5 py-2.5 rounded-xl inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? "Saving..." : "Save All Changes"}
          </button>
        </div>
      </div>
    </main>
  );
}

export default function GoogleFormsQuizEditorPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Loading Quiz Editor...
        </div>
      }
    >
      <GoogleFormsQuizEditorInner />
    </Suspense>
  );
}