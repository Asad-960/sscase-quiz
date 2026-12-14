import "server-only";

import type { AttemptRecord, GradedAnswer, QuestionItem } from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { gradeSavedAttempt, responsesForSubmission } from "@/lib/quiz-engine";

export const ATTEMPT_SUMMARY = "id,quiz_id,user_id,student_name,roll_no,university,status,current_q,total_q,score,tab_switches,started_at,submitted_at,expires_at";

export function cleanCounter(value: number, max: number) {
  return Number.isSafeInteger(value) ? Math.min(max, Math.max(0, value)) : 0;
}

export function publicAttempt(attempt: AttemptRecord, answers: GradedAnswer[] = []): AttemptRecord {
  const { id, quiz_id, user_id, student_name, roll_no, university, status, current_q, total_q,
    score, tab_switches, expires_at, started_at, submitted_at } = attempt;
  return { id, quiz_id, user_id, student_name, roll_no, university, status, current_q, total_q,
    score, tab_switches, expires_at, started_at, submitted_at, answers };
}

export async function finalizeAttempt(
  initial: AttemptRecord,
  bank: QuestionItem[],
  submission?: { receivedAt: number; displayAnswers: Record<number, string>; tabSwitches: number }
) {
  let attempt = initial;
  for (let retry = 0; retry < 4; retry++) {
    if (attempt.status === "completed") return attempt;
    const responses = responsesForSubmission(attempt, bank, submission);
    const graded = gradeSavedAttempt({ ...attempt, responses }, bank);
    const { data, error } = await supabaseAdmin.from("attempts")
      .update({
        status: "completed",
        current_q: attempt.total_q,
        score: graded.score,
        responses,
        answers: graded.gradedList,
        tab_switches: Math.max(attempt.tab_switches || 0, submission ? cleanCounter(submission.tabSwitches, 1_000_000) : 0),
        submitted_at: new Date().toISOString(),
        revision: (attempt.revision ?? 0) + 1,
      })
      .eq("id", attempt.id)
      .eq("status", "in_progress")
      .eq("revision", attempt.revision ?? 0)
      .select("*")
      .maybeSingle();
    if (error) return null;
    if (data) return data as AttemptRecord;

    const { data: refreshed } = await supabaseAdmin.from("attempts").select("*").eq("id", attempt.id).maybeSingle();
    if (!refreshed) return null;
    attempt = refreshed as AttemptRecord;
  }
  return null;
}

export async function finalizeExpiredAttempts(banks: Map<string, QuestionItem[]>) {
  if (!banks.size) return true;
  const cutoff = new Date().toISOString();
  const batchSize = 20;
  while (true) {
    const { data, error } = await supabaseAdmin.from("attempts")
      .select("*")
      .in("quiz_id", [...banks.keys()])
      .eq("status", "in_progress")
      .lte("expires_at", cutoff)
      .order("expires_at")
      .limit(batchSize);
    if (error) return false;
    const results = await Promise.all((data as AttemptRecord[]).map((attempt) =>
      finalizeAttempt(attempt, banks.get(attempt.quiz_id) ?? [])
    ));
    if (results.some((result) => !result)) return false;
    if (data.length < batchSize) return true;
  }
}

export async function listQuizAttempts(quizIds: string[], includeAnswers: boolean) {
  const attempts: AttemptRecord[] = [];
  if (!quizIds.length) return attempts;
  const pageSize = includeAnswers ? 100 : 500;
  for (let offset = 0; ; offset += pageSize) {
    const table = supabaseAdmin.from("attempts");
    const selection = includeAnswers ? table.select("*") : table.select(ATTEMPT_SUMMARY);
    const { data, error } = await selection
      .in("quiz_id", quizIds)
      .order("started_at", { ascending: false })
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) return null;
    attempts.push(...(data as AttemptRecord[]));
    if (data.length < pageSize) return attempts;
  }
}
