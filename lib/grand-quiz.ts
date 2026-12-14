import { shuffleIndices } from "./quiz-engine.ts";
import { questionError } from "./quiz-validation.ts";
import type { QuestionItem } from "./types";

export type GrandQuizSource = { quizId: string; count: number };

type SourceBank = {
  id: string;
  title: string;
  questions: QuestionItem[] | null;
};

export function parseGrandQuizSources(input: unknown): GrandQuizSource[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;

  const sources: GrandQuizSource[] = [];
  const seen = new Set<string>();
  for (const entry of input) {
    if (!entry || typeof entry.quizId !== "string" || !entry.quizId.trim() ||
        !Number.isSafeInteger(entry.count) || entry.count < 1) return null;
    const quizId = entry.quizId.trim();
    if (seen.has(quizId)) return null;
    seen.add(quizId);
    sources.push({ quizId, count: entry.count });
  }
  return sources;
}

export function buildGrandQuizBank(
  sources: GrandQuizSource[],
  banks: SourceBank[],
): { ok: true; questions: QuestionItem[] } | { ok: false; error: string } {
  const byId = new Map(banks.map((bank) => [bank.id, bank]));
  const questions: QuestionItem[] = [];

  for (const source of sources) {
    const bank = byId.get(source.quizId);
    if (!bank) return { ok: false, error: "A source quiz is no longer available in this subject." };

    const available = Array.isArray(bank.questions) ? bank.questions : [];
    if (source.count > available.length) {
      return { ok: false, error: `"${bank.title}" now has ${available.length} questions. Reduce its count and try again.` };
    }
    if (available.some(questionError)) {
      return { ok: false, error: `Fix the invalid questions in "${bank.title}" before using it as a source.` };
    }

    const selected = shuffleIndices(available.length).slice(0, source.count).sort((a, b) => a - b);
    for (const index of selected) {
      const item = available[index];
      questions.push({
        question: item.question.trim(),
        options: item.options.map((option) => option.trim()),
        correctAnswer: item.correctAnswer.trim(),
        explanation: item.explanation?.trim() || undefined,
      });
    }
  }

  return { ok: true, questions };
}
