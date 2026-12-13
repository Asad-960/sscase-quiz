import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { importQuestions } from "../lib/question-import.ts";
import {
  getAttemptDeadline,
  gradeSavedAttempt,
  materializeSanitizedQuestions,
  reconstructAttemptAnswers,
  remainingAttemptSeconds,
  responsesForSubmission,
} from "../lib/quiz-engine.ts";
import type { AttemptRecord } from "../lib/supabase";

const original = { question: "Original question", options: ["Correct", "Other"], correctAnswer: "Correct", explanation: "Note" };
const edited = { ...original, question: "Updated question", correctAnswer: "Other" };
const deadline = "2026-12-13T08:30:00.000Z";
const attempt: AttemptRecord = {
  id: "attempt", quiz_id: "quiz", user_id: "student", student_name: "Student", roll_no: "",
  university: "", status: "in_progress", current_q: 1, total_q: 1, score: 0,
  tab_switches: 0, order_map: [0], opt_orders: [[1, 0]], responses: [0],
  question_snapshot: [original], expires_at: deadline, answers: [],
  started_at: "2026-12-13T08:15:00.000Z", submitted_at: null,
};

test("server deadline uses whichever comes first, the time limit or closing time", () => {
  const start = Date.parse(attempt.started_at);
  assert.equal(getAttemptDeadline(start, 60, deadline), deadline);
  assert.equal(getAttemptDeadline(start, 10, deadline), "2026-12-13T08:25:00.000Z");
  assert.equal(getAttemptDeadline(start, 0, deadline), deadline);
  assert.equal(getAttemptDeadline(start, 0, null), null);
  assert.equal(remainingAttemptSeconds(deadline, Date.parse(deadline) - 1), 1);
  assert.equal(remainingAttemptSeconds(deadline, Date.parse(deadline)), 0);
});

test("the server grades saved answers when submission reaches the deadline", () => {
  const receivedAt = Date.parse(deadline);
  const displayAnswers = { 0: "Correct" };
  assert.deepEqual(responsesForSubmission(attempt, [edited], { receivedAt: receivedAt - 1, displayAnswers }), [1]);
  assert.deepEqual(responsesForSubmission(attempt, [edited], { receivedAt, displayAnswers }), [0]);
  assert.deepEqual(responsesForSubmission(attempt, [edited]), [0]);
});

test("grading and review preserve what the candidate saw, including the shuffled option order", () => {
  const graded = gradeSavedAttempt({ ...attempt, responses: [1] }, [edited]);
  assert.equal(graded.score, 1);
  assert.equal(graded.gradedList[0].question, original.question);
  const safeQuestion = materializeSanitizedQuestions([original], [0], [[1, 0]], true)[0];
  assert.deepEqual(safeQuestion.options, ["Other", "Correct"]);
  assert.equal("correctAnswer" in safeQuestion, false);
  assert.equal("explanation" in safeQuestion, false);
  assert.deepEqual(reconstructAttemptAnswers({ ...attempt, answers: graded.gradedList, question_snapshot: null }, [edited]),
    graded.gradedList);
});

test("imports a pipe-delimited options field, quoted CSV text, and an F answer key", async () => {
  const csv = 'Question,Options,Correct Answer,Explanation\n"Which, exactly?",one|two|three|four|five|six,F,"A note, with a comma"';
  assert.deepEqual(await importQuestions(new File([csv], "questions.csv")), [{
    question: "Which, exactly?", options: ["one", "two", "three", "four", "five", "six"],
    correctAnswer: "six", explanation: "A note, with a comma",
  }]);
});

test("imports Excel templates and preserves the original positions of letter keys", async () => {
  for (const bookType of ["xlsx", "biff8"] as const) {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ["Question", "Option A", "Option B", "Option C", "Option D", "Correct Answer", "Explanation"],
      ["Prompt", "First", "", "Third", "Fourth", "C", "Note"],
    ]));
    const data = XLSX.write(workbook, { type: "array", bookType });
    const questions = await importQuestions(new File([data], bookType === "xlsx" ? "bank.xlsx" : "bank.xls"));
    assert.equal(questions[0].correctAnswer, "Third");
    assert.equal(questions[0].explanation, "Note");
  }
});

test("JSON accepts named options and refuses to publish a question with an invalid answer", async () => {
  const bank = JSON.stringify({ questions: [
    { question: "Prompt", optionA: "First", optionE: "Fifth", answer: "E", note: "Note" },
  ] });
  assert.equal((await importQuestions(new File([bank], "bank.json")))[0].correctAnswer, "Fifth");
  const bad = JSON.stringify([{ question: "Prompt", options: ["One", "Two"], answer: "Three" }]);
  await assert.rejects(importQuestions(new File([bad], "bank.json")), /Question 1.*correct answer/);
});
