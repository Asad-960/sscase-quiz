"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { loginAsAdmin, checkAdminSession } from "./actions";
import {
  GraduationCap,
  ShieldCheck,
  Mail,
  Lock,
  User,
  Hash,
  Building2,
  BookOpen,
  ArrowRight,
  KeyRound,
} from "lucide-react";

export default function AuthLandingPage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loginRole, setLoginRole] = useState<"student" | "admin">("student");

  // Student Fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [university, setUniversity] = useState("");

  // Admin Passcode Field (No email required)
  const [adminPasscode, setAdminPasscode] = useState("");

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  useEffect(() => {
    async function redirectIfLoggedIn() {
      const isAdmin = await checkAdminSession();
      if (isAdmin) {
        router.replace("/admin");
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user) {
        router.replace("/dashboard");
        return;
      }

      setCheckingSession(false);
    }
    redirectIfLoggedIn();
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    setLoading(true);

    try {
      if (mode === "login" && loginRole === "admin") {
        // Direct Password-Only Admin Sign-In
        const res = await loginAsAdmin(adminPasscode);
        if (!res.ok) {
          throw new Error(res.error || "Invalid Admin / Faculty Passcode.");
        }
        router.push("/admin");
        return;
      }

      if (mode === "login" && loginRole === "student") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw new Error(error.message);
        router.push("/dashboard");
        return;
      }

      // Student Registration Only
      if (!fullName.trim() || !rollNo.trim() || !university.trim()) {
        throw new Error("Full Name, Roll Number, and University are all required.");
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            roll_no: rollNo.trim(),
            university: university.trim(),
            role: "student",
          },
        },
      });

      if (error) throw new Error(error.message);

      if (!data.session) {
        setInfoMsg(
          "Student account created! Check your email to confirm (or turn off Confirm Email in Supabase Auth) and sign in."
        );
        setMode("login");
        setLoginRole("student");
        return;
      }

      router.push("/dashboard");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading portal...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-900 text-white flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight text-base">Quiz @ Case</span>
              <span className="hidden sm:inline text-xs text-slate-500 ml-2 pl-2 border-l border-slate-200">
                University Examination &amp; Quiz System
              </span>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500">Academic Portal</span>
        </div>
      </header>

      {/* Main Split Content */}
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Editorial Column */}
        <div className="lg:col-span-6 space-y-6">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 px-3 py-1 rounded-md">
            <GraduationCap className="w-4 h-4" /> Structured University Testing
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight">
            Centralized Course Assessments &amp; Live Exam Monitoring
          </h1>

          <p className="text-slate-600 text-base leading-relaxed">
            Students register once with their roll number and university details to access all active course quizzes and review graded results. Faculty sign in directly with the authorized department passcode to publish question banks, monitor live rooms, and export Excel reports.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="font-semibold text-sm text-slate-900">Student Portal</div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                View all published quizzes, attempt timed single-question exams, and inspect answer keys.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="font-semibold text-sm text-slate-900">Faculty Console</div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Upload 500+ MCQs via JSON or Excel, monitor live attempts, and export multi-sheet reports.
              </p>
            </div>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-6 flex justify-center lg:justify-end">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xs p-6 sm:p-8 space-y-6">
            {/* Primary Mode Switcher: Sign In vs Student Registration */}
            <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-sm">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setErrorMsg("");
                }}
                className={`py-2 rounded-lg font-medium transition ${
                  mode === "login"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setLoginRole("student");
                  setErrorMsg("");
                }}
                className={`py-2 rounded-lg font-medium transition ${
                  mode === "register"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Student Register
              </button>
            </div>

            {/* Role Toggle Inside Sign-In Only */}
            {mode === "login" && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole("student");
                    setErrorMsg("");
                  }}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition ${
                    loginRole === "student"
                      ? "border-blue-900 bg-blue-50/70 text-blue-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <GraduationCap className="w-4 h-4" /> Student
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole("admin");
                    setErrorMsg("");
                  }}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition ${
                    loginRole === "admin"
                      ? "border-blue-900 bg-blue-50/70 text-blue-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" /> Admin / Faculty
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "login" && loginRole === "admin" ? (
                /* PASSWORD-ONLY ADMIN SIGN-IN (NO EMAIL FIELD) */
                <div className="space-y-3">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 leading-relaxed">
                    <strong className="text-slate-900">Restricted Faculty Access:</strong> Enter the authorized Admin Passcode to manage quizzes and live exam rooms.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Admin / Faculty Passcode <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="password"
                        required
                        autoFocus
                        placeholder="Enter required passcode"
                        value={adminPasscode}
                        onChange={(e) => setAdminPasscode(e.target.value)}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* STUDENT SIGN-IN OR STUDENT REGISTRATION */
                <>
                  {mode === "register" && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Full Name <span className="text-rose-600">*</span>
                        </label>
                        <div className="relative">
                          <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            required
                            placeholder="e.g. Asad Ullah Afzaal"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Roll Number / Registration ID <span className="text-rose-600">*</span>
                        </label>
                        <div className="relative">
                          <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            required
                            placeholder="e.g. 231-BSCS-042"
                            value={rollNo}
                            onChange={(e) => setRollNo(e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          University / Institution <span className="text-rose-600">*</span>
                        </label>
                        <div className="relative">
                          <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            required
                            placeholder="e.g. Sir Syed CASE Institute of Technology"
                            value={university}
                            onChange={(e) => setUniversity(e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Student Email Address <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="email"
                        required
                        placeholder="student@university.edu.pk"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Password <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        placeholder="Minimum 6 characters"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </>
              )}

              {errorMsg && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 rounded-xl">
                  {infoMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
              >
                {loading
                  ? "Verifying..."
                  : mode === "login" && loginRole === "admin"
                  ? "Access Admin Console"
                  : mode === "login"
                  ? "Sign In to Student Portal"
                  : "Create Student Account"}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        Quiz @ Case - Academic Examination Platform
      </footer>
    </main>
  );
}