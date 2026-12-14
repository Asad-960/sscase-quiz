"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { createGrandQuizAction } from "@/app/actions/teacher-quizzes";
import type { QuizRecord } from "@/lib/types";

type Props = {
  accessToken: string;
  subjectId: string;
  quizzes: QuizRecord[];
  onPublished: () => void;
};

const inputClass = "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-900 sm:text-sm";

export function GrandQuizForm({ accessToken, subjectId, quizzes, onPublished }: Props) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");

  const available = quizzes.filter((quiz) => (quiz.question_pool_size ?? 0) > 0);
  const sources = available
    .map((quiz) => ({ quizId: quiz.id, count: Number(counts[quiz.id] || 0) }))
    .filter(({ count }) => count > 0);
  const total = sources.reduce((sum, source) => sum + source.count, 0);

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (publishing) return;

    setError("");
    const form = new FormData(event.currentTarget);
    const readDate = (name: string) => {
      const value = String(form.get(name) || "");
      return value ? new Date(value).toISOString() : null;
    };

    let opensAt: string | null;
    let closesAt: string | null;
    try {
      opensAt = readDate("opensAt");
      closesAt = readDate("closesAt");
    } catch {
      setError("Enter valid dates for the opening and closing times.");
      return;
    }

    setPublishing(true);
    try {
      const result = await createGrandQuizAction(accessToken, {
        subjectId,
        title: String(form.get("title") || "").trim(),
        timerMinutes: Number(form.get("timerMinutes")),
        shuffleQuestions: form.has("shuffleQuestions"),
        sources,
        opensAt,
        closesAt,
      });
      if (result.ok) {
        onPublished();
      } else {
        setError(result.error || "Unable to publish the Grand Quiz.");
      }
    } catch {
      setError("Could not confirm publication. Check the quiz list before trying again.");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-labelledby="grand-quiz-title">
      <h2 id="grand-quiz-title" className="text-lg font-bold text-slate-950">Create a Grand Quiz</h2>
      <p className="mt-1 text-sm text-slate-600">Choose how many questions to take from each quiz. Students receive the same questions.</p>

      {available.length === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700">
          Publish a quiz in this subject before creating a Grand Quiz.
        </p>
      ) : (
        <form onSubmit={publish} className="mt-5">
          <fieldset disabled={publishing} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <label className="space-y-1 text-sm font-medium">
                <span>Quiz title</span>
                <input name="title" required className={inputClass} />
              </label>
              <label className="space-y-1 text-sm font-medium">
                <span>Time limit in minutes (0 for untimed)</span>
                <input name="timerMinutes" type="number" min={0} max={1440} step={1} required defaultValue={20} className={inputClass} />
              </label>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-900">Questions per source quiz</legend>
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                {available.map((quiz) => (
                  <label key={quiz.id} className="grid grid-cols-[minmax(0,1fr)_4.75rem] items-center gap-3 px-3 py-2.5">
                    <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                      <span className="block font-semibold text-slate-900">{quiz.title}</span>
                      <span className="block text-xs text-slate-600">{quiz.question_pool_size} available</span>
                    </span>
                    <input
                      aria-label={`Questions from ${quiz.title}`}
                      type="number"
                      min={0}
                      max={quiz.question_pool_size}
                      step={1}
                      value={counts[quiz.id] ?? ""}
                      placeholder="0"
                      onChange={(event) => setCounts((previous) => ({ ...previous, [quiz.id]: event.target.value }))}
                      className={inputClass}
                    />
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="min-w-0 space-y-1 text-sm font-medium">
                <span>Opens at (optional)</span>
                <input name="opensAt" type="datetime-local" className={inputClass} />
              </label>
              <label className="min-w-0 space-y-1 text-sm font-medium">
                <span>Closes at (optional)</span>
                <input name="closesAt" type="datetime-local" className={inputClass} />
              </label>
            </div>

            <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-slate-900">
              <input type="checkbox" name="shuffleQuestions" className="size-4 accent-blue-950" />
              Shuffle question order for each student
            </label>

            {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <p className="text-sm font-semibold tabular-nums" aria-live="polite">{total} {total === 1 ? "question" : "questions"} total</p>
              <button
                type="submit"
                disabled={publishing || total === 0}
                className="min-h-11 w-full rounded-lg bg-blue-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50 sm:w-auto"
              >
                {publishing ? "Publishing…" : "Publish Grand Quiz"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
