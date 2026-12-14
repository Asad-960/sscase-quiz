import type {
  AttemptRecord,
  GradedAnswer,
  QuestionItem,
  QuizRecord,
  QuizSettings,
  SanitizedQuestion,
} from "./types";

export function shuffleIndices(length: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildCompactAttemptPlan(
  questions: QuestionItem[],
  settings: QuizSettings
): {
  orderMap: number[];
  optOrders: number[][];
  responses: number[];
} {
  const allIndices = settings.shuffleQuestions
    ? shuffleIndices(questions.length)
    : Array.from({ length: questions.length }, (_, i) => i);

  const count = settings.isGrandQuiz
    ? questions.length
    : Math.min(Math.max(1, Number(settings.questionCount || 10)), questions.length);
  const orderMap = allIndices.slice(0, count);

  const optOrders = orderMap.map((qIdx) => {
    const optLen = questions[qIdx]?.options?.length || 0;
    return settings.shuffleOptions
      ? shuffleIndices(optLen)
      : Array.from({ length: optLen }, (_, i) => i);
  });

  const responses = Array(orderMap.length).fill(-1);

  return { orderMap, optOrders, responses };
}

export function materializeSanitizedQuestions(
  questions: QuestionItem[],
  orderMap: number[],
  optOrders: number[][],
  allowExplanation: boolean
): SanitizedQuestion[] {
  const result: SanitizedQuestion[] = [];

  for (let i = 0; i < orderMap.length; i++) {
    const qIdx = orderMap[i];
    const rawQ = questions[qIdx];
    if (!rawQ) continue;

    const optOrder =
      Array.isArray(optOrders[i]) && optOrders[i].length > 0
        ? optOrders[i]
        : Array.from({ length: rawQ.options.length }, (_, k) => k);

    const options = optOrder
      .map((oIdx) => rawQ.options[oIdx])
      .filter((val): val is string => val !== undefined);

    result.push({
      displayIndex: i,
      qIndex: qIdx,
      question: rawQ.question,
      options,
      hasExplanation: allowExplanation && Boolean(rawQ.explanation && rawQ.explanation.trim().length > 0),
    });
  }

  return result;
}

export function mapDisplayAnswersToCompactResponses(
  questions: QuestionItem[],
  orderMap: number[],
  optOrders: number[][],
  displayAnswers: Record<number, string>
): number[] {
  return orderMap.map((qIdx, displayIdx) => {
    const rawQ = questions[qIdx];
    const chosenText = displayAnswers[displayIdx];
    if (!rawQ || !chosenText) return -1;

    const optOrder =
      Array.isArray(optOrders[displayIdx]) && optOrders[displayIdx].length > 0
        ? optOrders[displayIdx]
        : Array.from({ length: rawQ.options.length }, (_, k) => k);

    const foundDisplayOptIdx = optOrder.findIndex((oIdx) => rawQ.options[oIdx] === chosenText);
    return foundDisplayOptIdx >= 0 ? foundDisplayOptIdx : -1;
  });
}

export function mapCompactResponsesToDisplayAnswers(
  questions: QuestionItem[],
  orderMap: number[],
  optOrders: number[][],
  responses: number[]
): Record<number, string> {
  const restored: Record<number, string> = {};

  for (let i = 0; i < orderMap.length; i++) {
    const qIdx = orderMap[i];
    const rawQ = questions[qIdx];
    const chosenDisplayIdx = typeof responses[i] === "number" ? responses[i] : -1;
    if (!rawQ || chosenDisplayIdx < 0) continue;

    const optOrder =
      Array.isArray(optOrders[i]) && optOrders[i].length > 0
        ? optOrders[i]
        : Array.from({ length: rawQ.options.length }, (_, k) => k);

    const canonicalOptIdx = optOrder[chosenDisplayIdx];
    if (canonicalOptIdx !== undefined && rawQ.options[canonicalOptIdx] !== undefined) {
      restored[i] = rawQ.options[canonicalOptIdx];
    }
  }

  return restored;
}

export function gradeCompactAttempt(
  questions: QuestionItem[],
  orderMap: number[],
  optOrders: number[][],
  responses: number[]
): {
  score: number;
  totalQ: number;
  gradedList: GradedAnswer[];
} {
  let score = 0;
  const gradedList: GradedAnswer[] = [];

  for (let i = 0; i < orderMap.length; i++) {
    const qIdx = orderMap[i];
    const rawQ = questions[qIdx];
    if (!rawQ) continue;

    const optOrder =
      Array.isArray(optOrders[i]) && optOrders[i].length > 0
        ? optOrders[i]
        : Array.from({ length: rawQ.options.length }, (_, k) => k);

    const chosenDisplayIdx = typeof responses[i] === "number" ? responses[i] : -1;
    const canonicalOptIdx =
      chosenDisplayIdx >= 0 && chosenDisplayIdx < optOrder.length ? optOrder[chosenDisplayIdx] : -1;
    const chosen =
      canonicalOptIdx >= 0 && canonicalOptIdx < rawQ.options.length
        ? rawQ.options[canonicalOptIdx]
        : "";

    const isCorrect = chosen !== "" && chosen.trim() === rawQ.correctAnswer.trim();
    if (isCorrect) score++;

    gradedList.push({
      question: rawQ.question,
      chosen,
      correct: rawQ.correctAnswer,
      isCorrect,
      explanation: rawQ.explanation,
    });
  }

  return {
    score,
    totalQ: gradedList.length,
    gradedList,
  };
}

export function reconstructAttemptAnswers(
  attempt: AttemptRecord,
  questions: QuestionItem[]
): GradedAnswer[] {
  if (Array.isArray(attempt.answers) && attempt.answers.length > 0) {
    return attempt.answers;
  }

  return gradeSavedAttempt(attempt, questions).gradedList;
}

export function gradeSavedAttempt(attempt: AttemptRecord, questions: QuestionItem[]) {
  return gradeCompactAttempt(
    attempt.question_snapshot ?? questions,
    attempt.order_map ?? [],
    attempt.opt_orders ?? [],
    attempt.responses ?? []
  );
}

export function responsesForSubmission(
  attempt: AttemptRecord,
  questions: QuestionItem[],
  submission?: { receivedAt: number; displayAnswers: Record<number, string> }
) {
  if (!submission || isAttemptExpired(attempt.expires_at, submission.receivedAt)) {
    return attempt.responses ?? [];
  }
  return mapDisplayAnswersToCompactResponses(
    attempt.question_snapshot ?? questions,
    attempt.order_map ?? [],
    attempt.opt_orders ?? [],
    submission.displayAnswers
  );
}

export function getAttemptDeadline(startedAt: number, timerMinutes: number, closesAt: string | null) {
  const timerDeadline = timerMinutes > 0 ? startedAt + timerMinutes * 60_000 : Infinity;
  const parsedClose = closesAt ? Date.parse(closesAt) : NaN;
  const deadline = Math.min(timerDeadline, Number.isFinite(parsedClose) ? parsedClose : Infinity);
  return Number.isFinite(deadline) ? new Date(deadline).toISOString() : null;
}

export function isAttemptExpired(deadline: string | null | undefined, now: number) {
  return Boolean(deadline && Date.parse(deadline) <= now);
}

export function remainingAttemptSeconds(deadline: string | null | undefined, now: number) {
  return deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000)) : null;
}

export function isQuizAvailableNow(
  quiz: Pick<QuizRecord, "is_active" | "opens_at" | "closes_at">,
  now = Date.now()
): { available: boolean; reason?: string } {
  if (!quiz.is_active) {
    return { available: false, reason: "This assessment is currently closed by the instructor." };
  }

  if (quiz.opens_at && new Date(quiz.opens_at).getTime() > now) {
    return {
      available: false,
      reason: `This assessment opens on ${new Date(quiz.opens_at).toLocaleString()}.`,
    };
  }

  if (quiz.closes_at && new Date(quiz.closes_at).getTime() <= now) {
    return {
      available: false,
      reason: `This assessment closed on ${new Date(quiz.closes_at).toLocaleString()}.`,
    };
  }

  return { available: true };
}
