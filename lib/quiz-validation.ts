import type { QuestionItem, QuizSettings } from "./supabase";

export function questionError(item: QuestionItem): string | null {
  if (typeof item?.question !== "string" || !item.question.trim()) return "Enter a question.";
  if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 6 ||
      item.options.some((option) => typeof option !== "string" || !option.trim())) {
    return "Enter two to six non-empty options.";
  }
  const options = item.options.map((option) => option.trim());
  if (new Set(options).size !== options.length) return "Use distinct answer options.";
  if (typeof item.correctAnswer !== "string" || !options.includes(item.correctAnswer.trim())) {
    return "Select a correct answer from the options.";
  }
  if (item.explanation != null && typeof item.explanation !== "string") return "Use text for the explanation.";
  return null;
}

export function quizValidationError(quiz: {
  title: string;
  admin_code: string;
  questions: QuestionItem[];
  settings: QuizSettings;
  opens_at?: string | null;
  closes_at?: string | null;
}): string | null {
  if (typeof quiz.title !== "string" || !quiz.title.trim()) return "Enter an assessment title.";
  if (typeof quiz.admin_code !== "string") return "Enter a valid monitor passcode.";
  const code = quiz.admin_code.trim();
  if (code && code !== "monitor2026" && code.length < 12) {
    return "Use at least 12 characters for the monitor passcode, or leave it blank to generate one.";
  }
  if (!Array.isArray(quiz.questions) || !quiz.questions.length) return "Add at least one question.";
  for (const [index, question] of quiz.questions.entries()) {
    const error = questionError(question);
    if (error) return `Question ${index + 1}. ${error}`;
  }
  if (new TextEncoder().encode(JSON.stringify(quiz.questions)).length > 500_000) {
    return "The question bank is too large. Split it into two assessments.";
  }
  if (!Number.isInteger(quiz.settings?.questionCount) ||
      quiz.settings.questionCount < 1 || quiz.settings.questionCount > quiz.questions.length) {
    return "Choose a question count within the size of the bank.";
  }
  if (!Number.isInteger(quiz.settings.timerMinutes) || quiz.settings.timerMinutes < 0 ||
      quiz.settings.timerMinutes > 1_440) return "Enter a time limit of 0 to 1,440 whole minutes.";

  const opens = quiz.opens_at ? Date.parse(quiz.opens_at) : -Infinity;
  const closes = quiz.closes_at ? Date.parse(quiz.closes_at) : Infinity;
  if (Number.isNaN(opens) || Number.isNaN(closes) || opens >= closes) {
    return "The closing date must be after the opening date.";
  }
  return null;
}
