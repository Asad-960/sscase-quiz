"use client";
import { Suspense } from "react";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import * as XLSX from "xlsx";
import { supabase, QuizRecord, AttemptRecord } from "@/lib/supabase";
import {
  Download,
  Radio,
  Users,
  Award,
  Lock,
  Search,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";




function LiveAdminMonitorInner() {
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<QuizRecord | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [unlocked, setUnlocked] = useState(false);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed" | "flagged">("all");

  useEffect(() => {
    if (!id) return;

    async function fetchInitial() {
      const { data: qData } = await supabase.from("quizzes").select("*").eq("id", id).single();
      if (qData) setQuiz(qData as QuizRecord);

      const { data: aData } = await supabase
        .from("attempts")
        .select("*")
        .eq("quiz_id", id)
        .order("started_at", { ascending: false });
      if (aData) setAttempts(aData as AttemptRecord[]);
    }

    fetchInitial();

    const channel = supabase
      .channel(`quiz-monitor-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "attempts", filter: `quiz_id=eq.${id}` },
        (payload) => {
          if (payload.eventType === "INSERT") {
            setAttempts((prev) => [payload.new as AttemptRecord, ...prev]);
          } else if (payload.eventType === "UPDATE") {
            setAttempts((prev) =>
              prev.map((item) => (item.id === payload.new.id ? (payload.new as AttemptRecord) : item))
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id]);

  const exportMultiSheetExcel = () => {
    if (!quiz) return;

    // Sheet 1: Summary Results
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

    // Sheet 2: Detailed Question-by-Question Log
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
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
        Connecting to live room...
      </div>
    );
  }

  if (!unlocked) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (passcodeInput.trim() === quiz.admin_code) setUnlocked(true);
            else alert("Incorrect Monitor Passcode.");
          }}
          className="max-w-sm w-full bg-zinc-900/80 border border-zinc-800 rounded-2xl p-7 space-y-5 shadow-2xl"
        >
          <div className="flex items-center gap-2.5 font-bold text-lg">
            <Lock className="w-5 h-5 text-indigo-400" /> Monitor Passcode
          </div>
          <p className="text-xs text-zinc-400">
            Enter the monitor passcode configured for <strong className="text-zinc-200">{quiz.title}</strong>.
          </p>
          <input
            type="password"
            autoFocus
            placeholder="Enter Passcode"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            className="w-full bg-indigo-600 hover:bg-indigo-500 font-semibold py-2.5 rounded-xl text-sm transition"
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
    <main className="min-h-screen bg-zinc-950 text-zinc-100 py-8 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold bg-emerald-950/80 text-emerald-400 border border-emerald-800/80 px-2.5 py-0.5 rounded-full">
                <Radio className="w-3 h-3 animate-pulse" /> LIVE TELEMETRY
              </span>
              <span className="text-xs text-zinc-500">
                Auto-deletes {new Date(quiz.expires_at).toLocaleDateString()}
              </span>
            </div>
            <h1 className="text-2xl font-bold mt-1.5">{quiz.title}</h1>
          </div>

          <button
            onClick={exportMultiSheetExcel}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-2.5 rounded-xl text-sm flex items-center gap-2 self-start shadow-lg shadow-emerald-600/20 transition"
          >
            <Download className="w-4 h-4" /> Export 2-Sheet Excel (.xlsx)
          </button>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
            <div className="text-xs text-zinc-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-amber-400" /> Solving Now
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{activeCount}</div>
          </div>
          <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
            <div className="text-xs text-zinc-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Submitted
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{completed.length}</div>
          </div>
          <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
            <div className="text-xs text-zinc-400 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-indigo-400" /> Class Average
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{avgScore}%</div>
          </div>
          <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
            <div className="text-xs text-zinc-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" /> Tab-Switch Alerts
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{flaggedCount}</div>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-2.5" />
            <input
              placeholder="Search name, roll no, or university..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 focus:outline-none rounded-xl pl-10 pr-3.5 py-2 text-xs"
            />
          </div>
          <div className="flex gap-1.5 bg-zinc-900 p-1 rounded-xl border border-zinc-800 text-xs self-start">
            {(["all", "active", "completed", "flagged"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-lg capitalize transition ${
                  statusFilter === tab ? "bg-indigo-600 text-white font-medium" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Live Student Roster Table */}
        <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-950 text-zinc-400 uppercase tracking-wider border-b border-zinc-800">
                <tr>
                  <th className="py-3.5 px-4">Student & Roll No</th>
                  <th className="py-3.5 px-4">University</th>
                  <th className="py-3.5 px-4">Live Progress</th>
                  <th className="py-3.5 px-4">Integrity</th>
                  <th className="py-3.5 px-4">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {filteredAttempts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-zinc-500">
                      No matching student records yet.
                    </td>
                  </tr>
                ) : (
                  filteredAttempts.map((a) => {
                    const progressPct = Math.round((a.current_q / a.total_q) * 100);
                    return (
                      <tr key={a.id} className="hover:bg-zinc-800/30 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-zinc-100 text-sm">{a.student_name}</div>
                          <div className="text-zinc-400 font-mono text-[11px]">{a.roll_no}</div>
                        </td>
                        <td className="py-3.5 px-4 text-zinc-300">{a.university}</td>
                        <td className="py-3.5 px-4">
                          {a.status === "completed" ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-950 text-emerald-400 border border-emerald-800/80 px-2.5 py-1 rounded-full font-medium">
                              Completed
                            </span>
                          ) : (
                            <div className="space-y-1 max-w-[140px]">
                              <div className="flex justify-between text-[11px] text-amber-300 tabular-nums">
                                <span>Q{a.current_q} / {a.total_q}</span>
                                <span>{progressPct}%</span>
                              </div>
                              <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-amber-400 transition-all duration-300"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {a.tab_switches > 0 ? (
                            <span className="inline-flex items-center gap-1 bg-rose-950/70 text-rose-300 border border-rose-800/70 px-2.5 py-1 rounded-full font-medium tabular-nums">
                              <AlertTriangle className="w-3 h-3" /> {a.tab_switches} switch{a.tab_switches > 1 ? "es" : ""}
                            </span>
                          ) : (
                            <span className="text-zinc-500">Clean</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-sm tabular-nums">
                          {a.status === "completed" ? (
                            <span className="text-indigo-400">
                              {a.score} / {a.total_q}{" "}
                              <span className="text-xs font-normal text-zinc-400">
                                ({Math.round((a.score / a.total_q) * 100)}%)
                              </span>
                            </span>
                          ) : (
                            <span className="text-zinc-600">—</span>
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
    </main>
  );
}

export default function LiveAdminMonitor() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <LiveAdminMonitorInner />
    </Suspense>
  );
}
