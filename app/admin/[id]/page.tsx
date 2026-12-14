"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { AttemptRecord, QuizRecord } from "@/lib/types";
import { getMonitorSessionDataAction, monitorAttemptControlAction } from "@/app/actions/monitor";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";

function LiveTelemetryMonitorInner() {
  const { id } = useParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [savedPasscode, setSavedPasscode] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [authError, setAuthError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const refreshInFlight = useRef<Promise<void> | null>(null);

  const [quiz, setQuiz] = useState<QuizRecord | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const loadMonitorData = useCallback(
    async (codeArg: string) => {
      const res = await (async () => {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          return await getMonitorSessionDataAction({
            quizId: id,
            accessToken: session?.access_token,
            monitorPasscode: codeArg || undefined,
          });
        } catch {
          return { ok: false, error: "Connection lost. The monitor will retry." } as const;
        }
      })();

      if (!res.ok) {
        setAuthError(res.error || "Quiz not found.");
        setLoading(false);
        return;
      }

      setQuiz(res.quiz || null);

      if (res.locked) {
        setLocked(true);
        setAttempts([]);
        setCanManage(false);
        if (codeArg) setAuthError("Invalid invigilator passcode.");
        setLoading(false);
        return;
      }

      setLocked(false);
      setCanManage(Boolean(res.canManage));
      setSavedPasscode(codeArg);
      setAuthError("");
      setAttempts(res.attempts || []);
      setLoading(false);
    },
    [id]
  );

  const fetchMonitorData = useCallback((code: string) => {
    if (refreshInFlight.current) return refreshInFlight.current;
    const request = loadMonitorData(code).finally(() => {
      refreshInFlight.current = null;
    });
    refreshInFlight.current = request;
    return request;
  }, [loadMonitorData]);

  useEffect(() => {
    if (!id) return;
    const initial = setTimeout(() => void fetchMonitorData(""), 0);
    return () => clearTimeout(initial);
  }, [id, fetchMonitorData]);

  useEffect(() => {
    if (loading || locked || !id || exporting || actionBusyId) return;
    const interval = setInterval(() => {
      if (!document.hidden) void fetchMonitorData(savedPasscode);
    }, 5000);

    return () => clearInterval(interval);
  }, [loading, locked, id, savedPasscode, fetchMonitorData, exporting, actionBusyId]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetchMonitorData(passcodeInput);
  };

  const handleAttemptAction = async (
    att: AttemptRecord,
    actionType: "force_submit" | "reset_attempt"
  ) => {
    const label =
      actionType === "force_submit"
        ? `Force-submit ${att.student_name}'s attempt using their currently saved answers?`
        : `Reset and delete ${att.student_name}'s attempt so they can start fresh?`;
    if (!window.confirm(label)) return;

    setActionBusyId(att.id);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await monitorAttemptControlAction({
        quizId: id,
        attemptId: att.id,
        actionType,
        accessToken: session?.access_token,
      });
      if (!res.ok) {
        setAuthError(res.error || "Action failed.");
        return;
      }
      await refreshInFlight.current;
      await fetchMonitorData(savedPasscode);
    } catch {
      setAuthError("Unable to confirm the change. Refresh the monitor before trying again.");
    } finally {
      setActionBusyId(null);
    }
  };

  const handleExportExcel = async () => {
    if (!quiz || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const [{ data: { session } }, XLSX] = await Promise.all([
        supabase.auth.getSession(),
        import("xlsx"),
      ]);
      const result = await getMonitorSessionDataAction({
        quizId: id,
        accessToken: session?.access_token,
        monitorPasscode: savedPasscode || undefined,
        includeAnswers: true,
      });
      if (!result.ok || result.locked || !result.attempts) {
        setExportError(result.error || "Unable to export results. Check your monitor access and retry.");
        return;
      }

      const summaryRows = result.attempts.map((a) => {
        const pct = a.total_q > 0 ? Math.round((a.score / a.total_q) * 100) : 0;
        return {
          "Student Name": a.student_name,
          "Roll Number": a.roll_no,
          University: a.university,
          Status: a.status === "completed" ? "Completed" : "In Progress",
          Score: a.score,
          "Total Questions": a.total_q,
          "Percentage (%)": pct,
          "Tab Switches": a.tab_switches,
          "Started At": new Date(a.started_at).toLocaleString(),
          "Submitted At": a.submitted_at ? new Date(a.submitted_at).toLocaleString() : "Active",
        };
      });

      const detailRows: Record<string, unknown>[] = [];
      result.attempts.forEach((a) => {
        if (Array.isArray(a.answers)) {
          a.answers.forEach((ans, idx) => {
            detailRows.push({
              "Student Name": a.student_name,
              "Roll Number": a.roll_no,
              "Question #": idx + 1,
              Question: ans.question,
              "Chosen Answer": ans.chosen || "Not Answered",
              "Correct Answer": ans.correct,
              Result: ans.isCorrect ? "Correct" : "Incorrect",
            });
          });
        }
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          summaryRows.length > 0 ? summaryRows : [{ Info: "No attempts recorded yet." }]
        ),
        "Summary_Results"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          detailRows.length > 0 ? detailRows : [{ Info: "No completed answers yet." }]
        ),
        "Detailed_Answers"
      );

      const safeTitle = quiz.title.replace(/[^a-zA-Z0-9_-]/g, "_");
      XLSX.writeFile(wb, `${safeTitle}_Results.xlsx`);
    } catch {
      setExportError("Unable to export results. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Connecting to Quiz @ Case Live Telemetry...
      </div>
    );
  }

  if (locked) {
    return (
      <main className="management-layout min-h-dvh bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-5 sm:p-7">
          <div className="space-y-1.5">
            <div className="w-10 h-10 rounded-xl bg-blue-950 text-white flex items-center justify-center mb-3">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Invigilator Monitor</h1>
            <p className="text-xs text-slate-500">
              {quiz?.title || "Assessment"} • Enter the monitor passcode to view live student
              progress.
            </p>
          </div>

          {authError && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
              {authError}
            </div>
          )}

          <form onSubmit={handleUnlock} className="space-y-3">
            <input
              type="password"
              required
              placeholder="Enter Monitor Passcode"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              className="w-full border border-slate-300 focus:border-blue-950 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              className="w-full bg-blue-950 hover:bg-blue-900 text-white font-semibold py-2.5 rounded-xl text-sm"
            >
              Unlock Live Monitor
            </button>
          </form>
        </div>
      </main>
    );
  }

  const completedAttempts = attempts.filter((a) => a.status === "completed");
  const activeAttempts = attempts.filter((a) => a.status === "in_progress");
  const avgPct =
    completedAttempts.length > 0
      ? Math.round(
          completedAttempts.reduce(
            (sum, a) => sum + (a.total_q > 0 ? (a.score / a.total_q) * 100 : 0),
            0
          ) / completedAttempts.length
        )
      : 0;
  const flaggedCount = attempts.filter((a) => a.tab_switches > 0).length;

  const backLink = quiz?.subject_id ? `/teacher/subjects/${quiz.subject_id}` : "/teacher";

  return (
    <main className="management-layout min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 flex flex-wrap items-center justify-between gap-2 py-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <Link
              href={backLink}
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 px-3 py-1.5 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </Link>
            <div className="h-4 w-px bg-slate-200" />
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-950" />
              <span className="font-bold text-sm text-slate-900">Quiz @ Case</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                <Radio className="w-3 h-3" /> {authError ? "Sync issue" : "Live"}
              </span>
            </div>
          </div>

          <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-2 sm:flex sm:w-auto">
            <button
              onClick={() => fetchMonitorData(savedPasscode)}
              className="min-h-11 justify-center px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync
            </button>
            <button
              onClick={handleExportExcel}
              disabled={exporting}
              className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 justify-center px-3 py-2 rounded-xl flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> {exporting ? "Exporting..." : "Export Excel (.xlsx)"}
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5 sm:py-8 sm:space-y-6">
        {authError && <p role="alert" className="text-sm text-rose-700">{authError}</p>}
        {exportError && <p role="alert" className="text-sm text-rose-700">{exportError}</p>}
        <div>
          <h1 className="text-xl font-bold text-slate-900 [overflow-wrap:anywhere] sm:text-2xl">{quiz?.title} — Live Telemetry</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Candidate progress and integrity flags refresh every five seconds.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Candidates</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {attempts.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">In Progress / Completed</div>
            <div className="text-2xl font-bold text-blue-950 mt-1 tabular-nums">
              {activeAttempts.length} / {completedAttempts.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Average Score</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{avgPct}%</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Tab Switch Alerts</div>
            <div
              className={`text-2xl font-bold mt-1 tabular-nums ${
                flaggedCount > 0 ? "text-amber-600" : "text-slate-700"
              }`}
            >
              {flaggedCount}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {attempts.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Waiting for students to begin this assessment...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table aria-label="Live candidate progress" className="management-records w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4">Student</th>
                    <th className="py-3.5 px-4">Roll No</th>
                    <th className="py-3.5 px-4">Status / Progress</th>
                    <th className="py-3.5 px-4">Score</th>
                    <th className="py-3.5 px-4">Tab Alerts</th>
                    <th className="py-3.5 px-4 text-right">Invigilator Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attempts.map((att) => {
                    const pct =
                      att.total_q > 0 ? Math.round((att.score / att.total_q) * 100) : 0;
                    return (
                      <tr key={att.id} className="hover:bg-slate-50/70">
                        <th scope="row" className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">{att.student_name}</div>
                          <div className="text-[11px] text-slate-400">{att.university}</div>
                        </th>
                        <td data-label="Roll No" className="py-3.5 px-4 font-mono font-semibold text-blue-950">
                          {att.roll_no}
                        </td>
                        <td data-label="Status / Progress" className="py-3.5 px-4">
                          {att.status === "completed" ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Submitted
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <Clock className="w-3.5 h-3.5" /> Q{att.current_q} of {att.total_q}
                            </span>
                          )}
                        </td>
                        <td data-label="Score" className="py-3.5 px-4 font-bold tabular-nums">
                          {att.status === "completed"
                            ? `${att.score}/${att.total_q} (${pct}%)`
                            : "—"}
                        </td>
                        <td data-label="Tab Alerts" className="py-3.5 px-4">
                          {att.tab_switches > 0 ? (
                            <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-semibold">
                              <AlertTriangle className="w-3 h-3" /> {att.tab_switches}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-400">
                              <ShieldCheck className="w-3.5 h-3.5" /> 0
                            </span>
                          )}
                        </td>
                        <td data-label="Invigilator Controls" className="py-3.5 px-4">
                          {canManage && <div className="flex flex-wrap items-center justify-end gap-2">
                            {att.status === "in_progress" && (
                              <button
                                onClick={() => handleAttemptAction(att, "force_submit")}
                                disabled={actionBusyId === att.id}
                                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold disabled:opacity-40"
                              >
                                Force Submit
                              </button>
                            )}
                            <button
                              onClick={() => handleAttemptAction(att, "reset_attempt")}
                              disabled={actionBusyId === att.id}
                              title="Reset Attempt"
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                            >
                              <RotateCcw className="w-3 h-3" /> Reset
                            </button>
                          </div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default function LiveTelemetryMonitorPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Connecting to Quiz @ Case Live Telemetry...
        </div>
      }
    >
      <LiveTelemetryMonitorInner />
    </Suspense>
  );
}
