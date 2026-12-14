import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGrandQuizBank, parseGrandQuizSources } from "../lib/grand-quiz.ts";
import { buildCompactAttemptPlan } from "../lib/quiz-engine.ts";
import type { QuizSettings } from "../lib/types";

function question(label: string) {
  return { question: label, options: ["Correct", "Other"], correctAnswer: "Correct" };
}

const banks = [
  { id: "a", title: "Quiz A", questions: ["A1", "A2", "A3"].map(question) },
  { id: "b", title: "Quiz B", questions: ["B1", "B2", "B3"].map(question) },
];

test("Grand Quiz rejects empty sources, duplicate IDs, and invalid counts", () => {
  for (const invalid of [[], [{ quizId: "a", count: 0 }], [{ quizId: "a", count: -2 }],
    [{ quizId: "a", count: 1.5 }], [{ quizId: "a", count: "2" }],
    [{ quizId: "a", count: 1 }, { quizId: " a ", count: 1 }]]) {
    assert.equal(parseGrandQuizSources(invalid), null);
  }
  assert.deepEqual(parseGrandQuizSources([{ quizId: "a", count: 2 }]), [{ quizId: "a", count: 2 }]);
});

test("Grand Quiz takes each quota without replacement and copies bank content", () => {
  const result = buildGrandQuizBank([{ quizId: "a", count: 2 }, { quizId: "b", count: 1 }], banks);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const names = result.questions.map((item) => item.question);
  assert.equal(names.length, 3);
  assert.equal(names.filter((name) => name.startsWith("A")).length, 2);
  assert.equal(names.filter((name) => name.startsWith("B")).length, 1);
  assert.equal(new Set(names).size, 3);
  assert.notEqual(result.questions[0].options, banks[0].questions.find((item) => item.question === names[0])?.options);
});

test("Grand Quiz rejects sources missing from the subject or with stale counts", () => {
  assert.match(
    (buildGrandQuizBank([{ quizId: "missing", count: 1 }], banks) as { error: string }).error,
    /no longer available in this subject/,
  );
  assert.match(
    (buildGrandQuizBank([{ quizId: "a", count: 4 }], banks) as { error: string }).error,
    /Reduce its count/,
  );
});

test("Grand Quiz rejects invalid legacy banks without publishing a partial set", () => {
  const result = buildGrandQuizBank([{ quizId: "a", count: 1 }, { quizId: "bad", count: 1 }], [
    ...banks, { id: "bad", title: "Invalid", questions: [{ ...question("Invalid"), correctAnswer: "Unknown" }] },
  ]);
  assert.deepEqual(result, { ok: false, error: 'Fix the invalid questions in "Invalid" before using it as a source.' });
});

test("Grand Quiz uses its entire published set with and without shuffled order", () => {
  const bank = banks.flatMap((entry) => entry.questions);
  const settings: QuizSettings = {
    isGrandQuiz: true, questionCount: 1, shuffleQuestions: false, shuffleOptions: false,
    oneAtATime: true, timerMinutes: 10, showReviewAfterSubmit: true,
    trackTabSwitches: false, allowRetakes: false,
  };
  const ordered = buildCompactAttemptPlan(bank, settings).orderMap;
  assert.deepEqual(ordered, [0, 1, 2, 3, 4, 5]);
  for (let round = 0; round < 5; round++) {
    const plan = buildCompactAttemptPlan(bank, { ...settings, shuffleQuestions: true });
    assert.deepEqual(plan.orderMap.slice().sort((a, b) => a - b), ordered);
  }
  assert.deepEqual(buildCompactAttemptPlan(bank, { ...settings, isGrandQuiz: false }).orderMap, [0]);
});
