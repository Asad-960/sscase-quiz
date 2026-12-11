"use client";

import { Suspense, useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import * as XLSX from "xlsx";
import { supabase, QuizRecord, AttemptRecord } from "@/lib/supabase";
import { checkAdminSession } from "@/app/actions";
import {
  Download,
  Radio,
  Users,
  Award,
  Lock,
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  RefreshCw,
  Eye,
  X,
} from "lucide-react";

function LiveAdminMonitorInner() {
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<QuizRecord | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState<string>("");
  const [selectedAttempt, setSelectedAttempt] = useState<AttemptRecord | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed" | "flagged">("all");

  const fetchAttempts = useCallback(async () => {
    if (!id) return;
    setRefreshing(true);
    const { data: aData, error } = await supabase
      .from("attempts")
      .select("*")
      .eq("quiz_id", id)
      .order("started_at", { ascending: false });

    if (!error && aData) {
      setAttempts(aData as AttemptRecord[]);
      setLastSynced(new Date().toLocaleTimeString());
    }
    setRefreshing(false);
  }, [id]);

  useEffect(() => {
    if (!id) return;

    async function initMonitor() {
      const isAdmin = await checkAdminSession();
      if (isAdmin) setUnlocked(true);

      const { data: qData } = await supabase.from("quizzes").select("*").eq("id", id).single();
      if (qData) setQuiz(qData as QuizRecord);

      await fetchAttempts();
    }

    initMonitor();

    // 1. Live WebSocket Subscription
    const channel = supabase
      .channel(`quiz-monitor-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "attempts", filter: `quiz_id=eq.${id}` },
        (payload) => {
          if (payload.eventType === "INSERT") {
            setAttempts((prev) => {
              const incoming = payload.new as AttemptRecord;
              if (prev.some((x) => x.id === incoming.id)) return prev;
              return [incoming, ...prev];
            });
          } else if (payload.eventType === "UPDATE") {
            setAttempts((prev) =>
              prev.map((item) => (item.id === payload.new.id ? (payload.new as AttemptRecord) : item))
            );
          }
          setLastSynced(new Date().toLocaleTimeString());
        }
      )
      .subscribe();

    // 2. 5-Second Fallback Sync (guarantees live telemetry even behind strict campus firewalls)
    const pollInterval = setInterval(() => {
      fetchAttempts();
    }, 5000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [id, fetchAttempts]);

  const exportMultiSheetExcel = () => {
    if (!quiz) return;

    const summaryRows = attempts.map((a) => ({
      "Student Name": a.student_name,
      "Roll Number": a.roll_no,
      University: a.university,
      Status: a.status === "completed" ? "Completed" : `In Progress (Q${a.current_q}/${a.total_q})`,
      Score: a.score,
      "Total Questions": a.total_q,
      "Percentage (%)": a.total_q > 0 ? Math.round((a.score / a.total_q) * 100) : 0,
      "Tab Switches": a.tab_switches,
      "Started At": new Date(a.started_at).toLocaleString(),
      "Submitted At": a.submitted_at ? new Date(a.submitted_at).toLocaleString() : "-",
    }));

    const detailRows: Record<string, unknown>[] = [];
    attempts.forEach((a) => {
      if (Array.isArray(a.answers)) {
        a.answers.forEach((ans, idx) => {
          detailRows.push({
            "Student Name": a.student_name,
            "Roll Number": a.roll_no,
            University: a.university,
            "Q#": idx + 1,
            Question: ans.question,
            "Student Answer": ans.chosen || "Unanswered",
            "Correct Answer": ans.correct,
            Result: ans.isCorrect ? "Correct" : "Incorrect",
          });
        });
      }
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Summary_Results");
    if (detailRows.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), "Detailed_Answers");
    }
    XLSX.writeFile(wb, `${quiz.title.replace(/\s+/g, "_")}_Full_Report.xlsx`);
  };

  if (!quiz) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Connecting to live monitor...
      </div>
    );
  }

  if (!unlocked) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (passcodeInput.trim() === quiz.admin_code) setUnlocked(true);
            else alert("Incorrect Monitor Passcode.");
          }}
          className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-7 space-y-5 shadow-xs"
        >
          <div className="flex items-center gap-2.5 font-bold text-lg text-slate-900">
            <Lock className="w-5 h-5 text-blue-900" /> Invigilator Passcode
          </div>
          <p className="text-xs text-slate-500">
            Enter the monitor passcode configured for <strong className="text-slate-800">{quiz.title}</strong>.
          </p>
          <input
            type="password"
            autoFocus
            placeholder="Enter Passcode"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            className="w-full bg-blue-900 hover:bg-blue-800 text-white font-semibold py-2.5 rounded-xl text-sm transition"
          >
            Unlock Live Telemetry
          </button>
        </form>
      </main>
    );
  }

  const completed = attempts.filter((a) => a.status === "completed");
  const activeCount = attempts.length - completed.length;
  const flaggedCount = attempts.filter((a) => a.tab_switches > 0).length;
  const avgScore =
    completed.length > 0
      ? Math.round(completed.reduce((sum, a) => sum + (a.score / a.total_q) * 100, 0) / completed.length)
      : 0;

  const filteredAttempts = attempts.filter((a) => {
    const matchesSearch =
      a.student_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.roll_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.university.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;
    if (statusFilter === "active") return a.status === "in_progress";
    if (statusFilter === "completed") return a.status === "completed";
    if (statusFilter === "flagged") return a.tab_switches > 0;
    return true;
  });

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="space-y-1.5">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to All Quizzes
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                <Radio className="w-3 h-3 animate-pulse" /> LIVE TELEMETRY
              </span>
              {quiz.course_code && (
                <span className="text-xs font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                  {quiz.course_code}
                </span>
              )}
              {lastSynced && (
                <span className="text-[11px] text-slate-400">Synced {lastSynced}</span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{quiz.title}</h1>
          </div>

          <div className="flex items-center gap-2.5 self-start">
            <button
              onClick={fetchAttempts}
              className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button
              onClick={exportMultiSheetExcel}
              className="bg-emerald-700 hover:bg-emerald-600 text-white font-semibold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition"
            >
              <Download className="w-4 h-4" /> Export 2-Sheet Excel (.xlsx)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-amber-600" /> Solving Now
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{activeCount}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Submitted
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{completed.length}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-blue-900" /> Class Average
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{avgScore}%</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> Tab Alerts
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{flaggedCount}</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
            <input
              placeholder="Search student name, roll no, or university..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-slate-200 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2 text-xs"
            />
          </div>
          <div className="flex gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs self-start">
            {(["all", "active", "completed", "flagged"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-lg capitalize font-medium transition ${
                  statusFilter === tab
                    ? "bg-blue-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4">Student &amp; Roll No</th>
                  <th className="py-3.5 px-4">University</th>
                  <th className="py-3.5 px-4">Live Progress</th>
                  <th className="py-3.5 px-4">Integrity</th>
                  <th className="py-3.5 px-4">Score</th>
                  <th className="py-3.5 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAttempts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No matching student records yet.
                    </td>
                  </tr>
                ) : (
                  filteredAttempts.map((a) => {
                    const progressPct = Math.round((a.current_q / a.total_q) * 100);
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 text-sm">{a.student_name}</div>
                          <div className="text-slate-500 font-mono text-[11px]">{a.roll_no}</div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">{a.university}</td>
                        <td className="py-3.5 px-4">
                          {a.status === "completed" ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-full font-semibold">
                              Completed
                            </span>
                          ) : (
                            <div className="space-y-1 max-w-[140px]">
                              <div className="flex justify-between text-[11px] text-amber-700 font-semibold tabular-nums">
                                <span>
                                  Q{a.current_q} / {a.total_q}
                                </span>
                                <span>{progressPct}%</span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-amber-500 transition-all duration-300"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {a.tab_switches > 0 ? (
                            <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1 rounded-full font-semibold tabular-nums">
                              <AlertTriangle className="w-3 h-3" /> {a.tab_switches} switch
                              {a.tab_switches > 1 ? "es" : ""}
                            </span>
                          ) : (
                            <span className="text-slate-400">Clean</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-sm tabular-nums">
                          {a.status === "completed" ? (
                            <span className="text-blue-900">
                              {a.score} / {a.total_q}{" "}
                              <span className="text-xs font-normal text-slate-500">
                                ({Math.round((a.score / a.total_q) * 100)}%)
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {a.status === "completed" && Array.isArray(a.answers) && a.answers.length > 0 ? (
                            <button
                              onClick={() => setSelectedAttempt(a)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-900 hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" /> Sheet
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Student Answer Sheet Inspection Modal */}
      {selectedAttempt && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">{selectedAttempt.student_name}</h3>
                <p className="text-xs text-slate-500 font-mono">
                  {selectedAttempt.roll_no} • Score: {selectedAttempt.score}/{selectedAttempt.total_q}
                </p>
              </div>
              <button
                onClick={() => setSelectedAttempt(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3 text-xs">
              {selectedAttempt.answers.map((ans, idx) => (
                <div
                  key={idx}
                  className={`border rounded-xl p-3.5 space-y-1 ${
                    ans.isCorrect ? "border-emerald-200 bg-emerald-50/30" : "border-rose-200 bg-rose-50/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-slate-900">
                      {idx + 1}. {ans.question}
                    </p>
                    {ans.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                  </div>
                  <p className={ans.isCorrect ? "text-emerald-700" : "text-rose-700"}>
                    Selected: {ans.chosen || "Unanswered"}
                  </p>
                  {!ans.isCorrect && <p className="text-emerald-700">Correct: {ans.correct}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default function LiveAdminMonitor() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Loading monitor...
        </div>
      }
    >
      <LiveAdminMonitorInner />
    </Suspense>
  );
}