"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getCurrentUserRoleAction, loginAsAdmin, verifyTeacherAccountAction } from "@/app/actions/auth";
import {
  BookOpen,
  GraduationCap,
  ShieldCheck,
  Mail,
  Lock,
  User,
  Hash,
  Building2,
  ArrowRight,
  AlertCircle,
} from "lucide-react";

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function clearStaleLocalAuth() {
  try {
    await withTimeout(supabase.auth.signOut({ scope: "local" }), 600, undefined);
  } catch {
    // Ignore storage lock errors during cleanup
  }
}

function HomePortalInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next") || "";
  const safeNextPath = /^\/(?:join|quiz|dashboard\/subjects)\/[a-zA-Z0-9-]+(?:\?retake=1)?$/.test(rawNext)
    ? rawNext
    : "";
  const initialMode = searchParams.get("mode") === "register" ? "register" : "signin";

  const [checkingSession, setCheckingSession] = useState(true);
  const [roleTab, setRoleTab] = useState<"student" | "faculty">("student");
  const [studentAuthMode, setStudentAuthMode] = useState<"signin" | "register">(initialMode);

  // Student fields
  const [fullName, setFullName] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [university, setUniversity] = useState("CASE Islamabad");
  const [studentEmail, setStudentEmail] = useState("");
  const [studentPassword, setStudentPassword] = useState("");

  // Faculty fields
  const [facultyEmail, setFacultyEmail] = useState("");
  const [facultyPassword, setFacultyPassword] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  useEffect(() => {
    let active = true;
    async function checkExistingSession() {
      try {
        const sessionRes = await withTimeout(
          supabase.auth.getSession(),
          3000,
          { data: { session: null }, error: null }
        );
        const token = sessionRes.data.session?.access_token;

        const resolved = await withTimeout(
          getCurrentUserRoleAction(token),
          3500,
          { role: null } as Awaited<ReturnType<typeof getCurrentUserRoleAction>>
        );

        if (!active) return;

        if (resolved.role === "admin") {
          router.replace("/admin");
          return;
        }
        if (resolved.role === "teacher") {
          router.replace("/teacher");
          return;
        }
        if (resolved.role === "student") {
          router.replace(safeNextPath || "/dashboard");
          return;
        }
      } catch {
        // Fall through to login form if session check fails
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    checkExistingSession();
    return () => {
      active = false;
    };
  }, [router, safeNextPath]);

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg("");
    setInfoMsg("");
    setSubmitting(true);

    try {
      if (studentAuthMode === "register") {
        if (
          !fullName.trim() ||
          !rollNo.trim() ||
          !studentEmail.trim() ||
          studentPassword.length < 6
        ) {
          setErrorMsg("Please complete all fields (password must be at least 6 characters).");
          return;
        }

        await clearStaleLocalAuth();

        const { data, error } = await supabase.auth.signUp({
          email: studentEmail.trim().toLowerCase(),
          password: studentPassword,
          options: {
            data: {
              full_name: fullName.trim(),
              roll_no: rollNo.trim().toUpperCase(),
              university: university.trim() || "CASE Islamabad",
            },
          },
        });

        if (error) {
          setErrorMsg(error.message);
          return;
        }

        if (data.session) {
          window.location.assign(safeNextPath || "/dashboard");
          return;
        }

        setInfoMsg("Check your email for a confirmation link, then sign in.");
        setStudentAuthMode("signin");
        return;
      }

      // Student Sign In: clear any leftover session lock first
      await clearStaleLocalAuth();

      const { data, error } = await supabase.auth.signInWithPassword({
        email: studentEmail.trim().toLowerCase(),
        password: studentPassword,
      });

      if (error || !data.session) {
        setErrorMsg(error?.message || "Invalid email or password.");
        return;
      }

      const roleInfo = await getCurrentUserRoleAction(data.session.access_token);

      if (roleInfo.role === "teacher" || roleInfo.role === "admin") {
        await clearStaleLocalAuth();
        setErrorMsg(
          "This account belongs to Faculty/Admin. Please switch to the Faculty Portal tab to sign in."
        );
        return;
      }

      if (roleInfo.role !== "student") {
        await clearStaleLocalAuth();
        setErrorMsg("Student profile not found. Please register a student account first.");
        return;
      }

      window.location.assign(safeNextPath || "/dashboard");
    } catch {
      setErrorMsg("Unable to complete authentication. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFacultySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg("");
    setInfoMsg("");

    const emailTrimmed = facultyEmail.trim();
    const passTrimmed = facultyPassword;

    if (!passTrimmed) {
      setErrorMsg("Please enter your password.");
      return;
    }

    setSubmitting(true);

    try {
      // Stealth Super Admin verification when Email is left blank
      if (!emailTrimmed) {
        await clearStaleLocalAuth();
        const adminRes = await loginAsAdmin(passTrimmed);
        if (adminRes.ok) {
          router.replace("/admin");
          return;
        }
        setErrorMsg(adminRes.error || "Invalid faculty credentials.");
        return;
      }

      // Standard Faculty / Teacher authentication
      await clearStaleLocalAuth();

      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailTrimmed.toLowerCase(),
        password: passTrimmed,
      });

      if (error || !data.session) {
        setErrorMsg("Invalid faculty email or password.");
        return;
      }

      const verifyRes = await verifyTeacherAccountAction(data.session.access_token);
      if (!verifyRes.ok) {
        await clearStaleLocalAuth();
        setErrorMsg(verifyRes.error || "Access denied.");
        return;
      }

      router.replace("/teacher");
    } catch {
      setErrorMsg("Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Quiz @ Case...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
      {/* Top Institutional Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-950 text-white flex items-center justify-center shadow-2xs">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-lg tracking-tight text-slate-900">Quiz @ Case</span>
              <span className="hidden sm:inline-block ml-2.5 text-xs text-slate-500 border-l border-slate-200 pl-2.5">
                University Examination &amp; Assessment Portal
              </span>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500">Academic Portal</span>
        </div>
      </header>

      {/* Main Content */}
      <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 grid grid-cols-1 items-start gap-6 py-5 sm:py-8 lg:grid-cols-12 lg:items-center lg:gap-10 lg:py-10">
        {/* Right Unified Sign-In Card */}
        <div className="lg:col-span-6 lg:col-start-7 lg:row-start-1">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 shadow-xs space-y-4 sm:space-y-6">
            {/* Role Selector Tabs */}
            <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setRoleTab("student");
                  setSubmitting(false);
                  setErrorMsg("");
                  setInfoMsg("");
                }}
                className={`flex items-center justify-center min-h-11 gap-1.5 rounded-lg px-1.5 py-2 text-xs font-semibold transition ${
                  roleTab === "student"
                    ? "bg-white text-blue-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <GraduationCap className="w-4 h-4" /> Student Portal
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoleTab("faculty");
                  setSubmitting(false);
                  setErrorMsg("");
                  setInfoMsg("");
                }}
                className={`flex items-center justify-center min-h-11 gap-1.5 rounded-lg px-1.5 py-2 text-xs font-semibold transition ${
                  roleTab === "faculty"
                    ? "bg-white text-blue-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <ShieldCheck className="w-4 h-4" /> Faculty Portal
              </button>
            </div>

            {safeNextPath && roleTab === "student" && (
              <div className="text-xs bg-blue-50 border border-blue-200 text-blue-950 px-3.5 py-2.5 rounded-xl">
                Sign in or create a student account to accept your course invitation.
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-3 rounded-xl">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3.5 py-3 rounded-xl">
                {infoMsg}
              </div>
            )}

            {roleTab === "student" ? (
              <form onSubmit={handleStudentSubmit} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 pb-2">
                  <h2 className="font-bold text-base text-slate-900">
                    {studentAuthMode === "signin" ? "Student Sign In" : "Student Registration"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setStudentAuthMode(studentAuthMode === "signin" ? "register" : "signin");
                      setSubmitting(false);
                      setErrorMsg("");
                    }}
                    className="inline-flex min-h-11 items-center text-xs font-semibold text-blue-900 hover:underline"
                  >
                    {studentAuthMode === "signin"
                      ? "Create new account"
                      : "Already registered? Sign in"}
                  </button>
                </div>

                {studentAuthMode === "register" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name <span className="text-rose-600">*</span>
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="text"
                          placeholder="e.g., Ali Hassan"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Roll Number <span className="text-rose-600">*</span>
                        </label>
                        <div className="relative">
                          <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            type="text"
                            placeholder="23-CS-045"
                            value={rollNo}
                            onChange={(e) => setRollNo(e.target.value)}
                            className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm uppercase"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          University / Campus
                        </label>
                        <div className="relative">
                          <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            type="text"
                            placeholder="CASE Islamabad"
                            value={university}
                            onChange={(e) => setUniversity(e.target.value)}
                            className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="email"
                      required
                      placeholder="student@university.edu.pk"
                      value={studentEmail}
                      onChange={(e) => setStudentEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm"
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
                      placeholder="••••••••"
                      value={studentPassword}
                      onChange={(e) => setStudentPassword(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
                >
                  {submitting
                    ? "Authenticating..."
                    : studentAuthMode === "signin"
                    ? "Sign In to Student Portal"
                    : "Complete Registration"}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleFacultySubmit} className="space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="font-bold text-base text-slate-900">Faculty Sign In</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sign in with your institutional faculty credentials to manage courses and exams.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Faculty Email <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      autoComplete="username"
                      placeholder="faculty@case.edu.pk"
                      value={facultyEmail}
                      onChange={(e) => setFacultyEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm"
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
                      autoComplete="current-password"
                      placeholder="••••••••"
                      value={facultyPassword}
                      onChange={(e) => setFacultyPassword(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl text-base sm:text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
                >
                  {submitting ? "Verifying Credentials..." : "Sign In to Faculty Console"}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Left Institutional Overview */}
        <div className="space-y-4 lg:col-span-6 lg:col-start-1 lg:row-start-1 lg:space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-950 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
            <ShieldCheck className="w-4 h-4 text-blue-900" /> Proctored Subject Assessments
          </div>
          <h1 className="text-2xl sm:text-4xl font-bold text-slate-900 leading-tight tracking-tight">
            Structured Course Assessments for Faculty &amp; Students
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Enroll in your course subjects via instructor invitation links, complete timed or
            resumable assessments with automatic progress recovery, and review detailed answer
            explanations.
          </p>

          <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="font-bold text-slate-900">Subject Workspaces</div>
              <p className="text-slate-500 leading-relaxed">
                Course-isolated quizzes, invite links, and roster tracking.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="font-bold text-slate-900">Connection-Safe Resume</div>
              <p className="text-slate-500 leading-relaxed">
                Continuous server autosave restores sessions after network drops.
              </p>
            </div>
          </div>
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-400">
        Quiz @ Case • Secure Academic Examination System
      </footer>
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
          Loading Quiz @ Case...
        </div>
      }
    >
      <HomePortalInner />
    </Suspense>
  );
}
