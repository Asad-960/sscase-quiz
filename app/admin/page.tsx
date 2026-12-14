"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { QuizRecord, SubjectRecord, UserProfile } from "@/lib/types";
import {
  adminCreateUserAction,
  adminDeleteSubjectAction,
  adminDeleteUserAction,
  adminUpdateUserAction,
  deleteQuizAction,
  getAdminOverviewAction,
} from "@/app/actions/admin";
import { logoutAdmin } from "@/app/actions/auth";
import {
  BookOpen,
  Users,
  GraduationCap,
  UserPlus,
  Pencil,
  Trash2,
  Search,
  LogOut,
  X,
  Radio,
  FolderKanban,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

export default function SuperAdminConsole() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"teachers" | "students" | "subjects">("teachers");

  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [bannerMsg, setBannerMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Create User Modal State
  const [createModalRole, setCreateModalRole] = useState<"teacher" | "student" | null>(null);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newDepartment, setNewDepartment] = useState("");
  const [newEmployeeId, setNewEmployeeId] = useState("");
  const [newRollNo, setNewRollNo] = useState("");
  const [newUniversity, setNewUniversity] = useState("CASE Islamabad");
  const [newPhone, setNewPhone] = useState("");
  const [savingCreate, setSavingCreate] = useState(false);

  // Edit User Modal State
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editDepartment, setEditDepartment] = useState("");
  const [editEmployeeId, setEditEmployeeId] = useState("");
  const [editRollNo, setEditRollNo] = useState("");
  const [editUniversity, setEditUniversity] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const loadOverview = useCallback(async () => {
    const res = await getAdminOverviewAction();
    if (!res.ok) {
      router.replace("/");
      return;
    }
    setTeachers(res.teachers || []);
    setStudents(res.students || []);
    setSubjects(res.subjects || []);
    setQuizzes(res.quizzes || []);
  }, [router]);

  useEffect(() => {
    async function init() {
      await loadOverview();
      setLoading(false);
    }
    init();
  }, [router, loadOverview]);

  const openCreateModal = (role: "teacher" | "student") => {
    setCreateModalRole(role);
    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setNewDepartment("");
    setNewEmployeeId("");
    setNewRollNo("");
    setNewUniversity("CASE Islamabad");
    setNewPhone("");
    setBannerMsg(null);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createModalRole) return;
    setSavingCreate(true);
    setBannerMsg(null);

    const res = await adminCreateUserAction({
      role: createModalRole,
      full_name: newName,
      email: newEmail,
      password: newPassword,
      department: newDepartment,
      employee_id: newEmployeeId,
      roll_no: newRollNo,
      university: newUniversity,
      phone: newPhone,
    });

    setSavingCreate(false);
    if (!res.ok) {
      setBannerMsg({ type: "err", text: res.error || "Failed to create account." });
      return;
    }

    setCreateModalRole(null);
    setBannerMsg({
      type: "ok",
      text: `${createModalRole === "teacher" ? "Faculty" : "Student"} account created successfully.`,
    });
    await loadOverview();
  };

  const openEditModal = (user: UserProfile) => {
    setEditingUser(user);
    setEditName(user.full_name);
    setEditEmail(user.email);
    setEditPassword("");
    setEditDepartment(user.department || "");
    setEditEmployeeId(user.employee_id || "");
    setEditRollNo(user.roll_no || "");
    setEditUniversity(user.university || "");
    setEditPhone(user.phone || "");
    setBannerMsg(null);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    setBannerMsg(null);

    const res = await adminUpdateUserAction({
      userId: editingUser.id,
      full_name: editName,
      email: editEmail,
      password: editPassword || undefined,
      department: editDepartment,
      employee_id: editEmployeeId,
      roll_no: editRollNo,
      university: editUniversity,
      phone: editPhone,
    });

    setSavingEdit(false);
    if (!res.ok) {
      setBannerMsg({ type: "err", text: res.error || "Failed to update user." });
      return;
    }

    setEditingUser(null);
    setBannerMsg({ type: "ok", text: "Account details updated." });
    await loadOverview();
  };

  const handleDeleteUser = async (user: UserProfile) => {
    const label = user.role === "teacher" ? "faculty member" : "student";
    const confirmed = window.confirm(
      `Permanently delete ${label} "${user.full_name}" (${user.email})? This removes their login and associated records.`
    );
    if (!confirmed) return;

    const res = await adminDeleteUserAction(user.id);
    if (!res.ok) {
      setBannerMsg({ type: "err", text: res.error || "Delete failed." });
      return;
    }
    setBannerMsg({ type: "ok", text: `Deleted ${user.full_name}.` });
    await loadOverview();
  };

  const handleDeleteSubject = async (subj: SubjectRecord) => {
    if (!window.confirm(`Delete subject "${subj.title}" and all its quizzes?`)) return;
    const res = await adminDeleteSubjectAction(subj.id);
    if (!res.ok) {
      setBannerMsg({ type: "err", text: res.error || "Failed to delete subject." });
      return;
    }
    await loadOverview();
  };

  const handleDeleteQuiz = async (quiz: QuizRecord) => {
    if (!window.confirm(`Delete quiz "${quiz.title}" permanently?`)) return;
    const res = await deleteQuizAction(quiz.id);
    if (!res.ok) {
      setBannerMsg({ type: "err", text: res.error || "Failed to delete quiz." });
      return;
    }
    await loadOverview();
  };

  const handleLogout = async () => {
    await logoutAdmin();
    router.replace("/");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Super Admin Console...
      </div>
    );
  }

  const qLower = searchQuery.trim().toLowerCase();
  const filteredTeachers = teachers.filter(
    (t) =>
      !qLower ||
      t.full_name.toLowerCase().includes(qLower) ||
      t.email.toLowerCase().includes(qLower) ||
      (t.department || "").toLowerCase().includes(qLower) ||
      (t.employee_id || "").toLowerCase().includes(qLower)
  );

  const filteredStudents = students.filter(
    (s) =>
      !qLower ||
      s.full_name.toLowerCase().includes(qLower) ||
      s.email.toLowerCase().includes(qLower) ||
      (s.roll_no || "").toLowerCase().includes(qLower) ||
      (s.university || "").toLowerCase().includes(qLower)
  );

  return (
    <main className="management-layout min-h-dvh bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 flex items-center justify-between gap-2 py-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-950 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight">Quiz @ Case</span>
              <span className="ml-2 hidden text-[11px] font-semibold uppercase sm:inline tracking-wider bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded">
                System Administration
              </span>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300 bg-white min-h-11 shrink-0 px-3 py-2 rounded-lg flex items-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5 sm:py-8 sm:space-y-6">
        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Faculty Accounts</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{teachers.length}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Registered Students</div>
            <div className="text-2xl font-bold text-blue-950 mt-1 tabular-nums">{students.length}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Active Subjects</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{subjects.length}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Assessments</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{quizzes.length}</div>
          </div>
        </div>

        {bannerMsg && (
          <div
            className={`flex items-center justify-between text-xs px-4 py-3 rounded-xl border ${
              bannerMsg.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-700"
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {bannerMsg.type === "ok" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              {bannerMsg.text}
            </span>
            <button onClick={() => setBannerMsg(null)} className="underline font-semibold ml-4">
              Dismiss
            </button>
          </div>
        )}

        {/* Controls Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="grid grid-cols-3 gap-1 bg-white p-1 rounded-xl border border-slate-200 sm:flex sm:self-start">
            <button
              onClick={() => {
                setActiveTab("teachers");
                setSearchQuery("");
              }}
              className={`flex min-h-11 items-center justify-center gap-1 px-1 py-2 text-center rounded-lg text-xs font-semibold transition sm:gap-1.5 sm:px-4 ${
                activeTab === "teachers"
                  ? "bg-blue-950 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="hidden size-3.5 shrink-0 sm:block" /> Faculty ({teachers.length})
            </button>
            <button
              onClick={() => {
                setActiveTab("students");
                setSearchQuery("");
              }}
              className={`flex min-h-11 items-center justify-center gap-1 px-1 py-2 text-center rounded-lg text-xs font-semibold transition sm:gap-1.5 sm:px-4 ${
                activeTab === "students"
                  ? "bg-blue-950 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <GraduationCap className="hidden size-3.5 shrink-0 sm:block" /> Students ({students.length})
            </button>
            <button
              onClick={() => {
                setActiveTab("subjects");
                setSearchQuery("");
              }}
              className={`flex min-h-11 items-center justify-center gap-1 px-1 py-2 text-center rounded-lg text-xs font-semibold transition sm:gap-1.5 sm:px-4 ${
                activeTab === "subjects"
                  ? "bg-blue-950 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FolderKanban className="hidden size-3.5 shrink-0 sm:block" /> Subjects &amp; Quizzes
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {activeTab !== "subjects" && (
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder={`Search ${activeTab}...`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 pr-3 py-2 bg-white border border-slate-200 focus:border-blue-900 focus:outline-none rounded-xl text-xs min-h-11 w-full"
                />
              </div>
            )}

            {activeTab === "teachers" && (
              <button
                onClick={() => openCreateModal("teacher")}
                className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 w-full justify-center px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition sm:w-auto"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add Faculty Account
              </button>
            )}

            {activeTab === "students" && (
              <button
                onClick={() => openCreateModal("student")}
                className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 w-full justify-center px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition sm:w-auto"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add Student Account
              </button>
            )}
          </div>
        </div>

        {/* TAB 1: FACULTY DIRECTORY */}
        {activeTab === "teachers" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {filteredTeachers.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <p className="text-sm font-medium text-slate-600">No faculty accounts found.</p>
                <button
                  onClick={() => openCreateModal("teacher")}
                  className="bg-blue-950 text-white text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Create First Teacher Account
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Faculty directory" className="management-records w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4">Faculty Name</th>
                      <th className="py-3.5 px-4">Email</th>
                      <th className="py-3.5 px-4">Department / ID</th>
                      <th className="py-3.5 px-4">Phone</th>
                      <th className="py-3.5 px-4">Created</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTeachers.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/70">
                        <th scope="row" className="py-3.5 px-4 font-bold text-slate-900">{t.full_name}</th>
                        <td data-label="Email" className="py-3.5 px-4 font-mono text-slate-700">{t.email}</td>
                        <td data-label="Department / ID" className="py-3.5 px-4 text-slate-600">
                          {t.department || "—"}
                          {t.employee_id ? ` • ${t.employee_id}` : ""}
                        </td>
                        <td data-label="Phone" className="py-3.5 px-4 text-slate-600">{t.phone || "—"}</td>
                        <td data-label="Created" className="py-3.5 px-4 text-slate-400">
                          {new Date(t.created_at).toLocaleDateString()}
                        </td>
                        <td data-label="Actions" className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => openEditModal(t)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              onClick={() => handleDeleteUser(t)}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                              title="Delete Teacher Account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ALL STUDENTS DIRECTORY */}
        {activeTab === "students" && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {filteredStudents.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">
                No registered students match your filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Student directory" className="management-records w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4">Student Name</th>
                      <th className="py-3.5 px-4">Roll No</th>
                      <th className="py-3.5 px-4">Email</th>
                      <th className="py-3.5 px-4">University</th>
                      <th className="py-3.5 px-4">Joined</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <th scope="row" className="py-3.5 px-4 font-bold text-slate-900">{s.full_name}</th>
                        <td data-label="Roll No" className="py-3.5 px-4 font-mono font-semibold text-blue-950">
                          {s.roll_no || "—"}
                        </td>
                        <td data-label="Email" className="py-3.5 px-4 font-mono text-slate-700">{s.email}</td>
                        <td data-label="University" className="py-3.5 px-4 text-slate-600">{s.university || "—"}</td>
                        <td data-label="Joined" className="py-3.5 px-4 text-slate-400">
                          {new Date(s.created_at).toLocaleDateString()}
                        </td>
                        <td data-label="Actions" className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => openEditModal(s)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              onClick={() => handleDeleteUser(s)}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                              title="Delete Student Account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: GLOBAL SUBJECTS & QUIZZES OVERSIGHT */}
        {activeTab === "subjects" && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                <h2 className="font-bold text-xs uppercase tracking-wider text-slate-600">
                  All Subjects ({subjects.length})
                </h2>
              </div>
              {subjects.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No subjects created yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table aria-label="All subjects" className="management-records w-full text-left text-xs">
                    <thead className="bg-slate-50/60 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">Course &amp; Title</th>
                        <th className="py-3 px-4">Instructor</th>
                        <th className="py-3 px-4">Enrolled</th>
                        <th className="py-3 px-4">Quizzes</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {subjects.map((sub) => (
                        <tr key={sub.id} className="hover:bg-slate-50/60">
                          <th scope="row" className="py-3.5 px-4">
                            <span className="font-mono font-semibold text-blue-950 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded mr-2">
                              {sub.course_code || "SUBJ"}
                            </span>
                            <span className="font-bold text-slate-900">{sub.title}</span>
                          </th>
                          <td data-label="Instructor" className="py-3.5 px-4 text-slate-700">{sub.teacher_name}</td>
                          <td data-label="Enrolled" className="py-3.5 px-4 tabular-nums font-semibold">
                            {sub.enrolled_count ?? 0}
                          </td>
                          <td data-label="Quizzes" className="py-3.5 px-4 tabular-nums">{sub.quiz_count ?? 0}</td>
                          <td data-label="Actions" className="py-3.5 px-4 text-right">
                            <button
                              onClick={() => handleDeleteSubject(sub)}
                              aria-label="Delete subject"
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                <h2 className="font-bold text-xs uppercase tracking-wider text-slate-600">
                  All Assessments ({quizzes.length})
                </h2>
              </div>
              {quizzes.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No assessments created yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table aria-label="All assessments" className="management-records w-full text-left text-xs">
                    <thead className="bg-slate-50/60 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">Quiz Title</th>
                        <th className="py-3 px-4">Pool / Exam</th>
                        <th className="py-3 px-4">Attempts</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {quizzes.map((q) => (
                        <tr key={q.id} className="hover:bg-slate-50/60">
                          <th scope="row" className="py-3.5 px-4 font-bold text-slate-900">{q.title}</th>
                          <td data-label="Pool / Exam" className="py-3.5 px-4 tabular-nums text-slate-600">
                            {q.settings.questionCount} of {q.question_pool_size ?? 0} Qs
                          </td>
                          <td data-label="Attempts" className="py-3.5 px-4 tabular-nums font-bold">
                            {q.attempt_count ?? 0}
                          </td>
                          <td data-label="Status" className="py-3.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full font-semibold ${
                                q.is_active
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {q.is_active ? "Open" : "Closed"}
                            </span>
                          </td>
                          <td data-label="Controls" className="py-3.5 px-4">
                            <div className="flex items-center justify-end gap-2">
                              <Link
                                href={`/admin/${q.id}`}
                                className="px-2.5 py-1.5 rounded-lg bg-blue-950 text-white font-semibold flex items-center gap-1"
                              >
                                <Radio className="w-3 h-3" /> Monitor
                              </Link>
                              <button
                                onClick={() => handleDeleteQuiz(q)}
                                aria-label="Delete assessment"
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* CREATE USER MODAL */}
      {createModalRole && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-3 backdrop-blur-2xs sm:p-4">
          <div className="bg-white border border-slate-200 max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl p-4 shadow-lg sm:max-h-[calc(100dvh-2rem)] sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-base text-slate-900">
                {createModalRole === "teacher" ? "Create Faculty Account" : "Create Student Account"}
              </h3>
              <button
                onClick={() => setCreateModalRole(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Full Name <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  placeholder={createModalRole === "teacher" ? "Dr. Ayesha Khan" : "Bilal Ahmed"}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Email Address <span className="text-rose-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="user@case.edu.pk"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Initial Password <span className="text-rose-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Minimum 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              {createModalRole === "teacher" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Department (Optional)
                    </label>
                    <input
                      placeholder="Computer Science"
                      value={newDepartment}
                      onChange={(e) => setNewDepartment(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Faculty ID (Optional)
                    </label>
                    <input
                      placeholder="FAC-104"
                      value={newEmployeeId}
                      onChange={(e) => setNewEmployeeId(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Roll Number (Optional)
                    </label>
                    <input
                      placeholder="23-CS-012"
                      value={newRollNo}
                      onChange={(e) => setNewRollNo(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      University (Optional)
                    </label>
                    <input
                      placeholder="CASE Islamabad"
                      value={newUniversity}
                      onChange={(e) => setNewUniversity(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone (Optional)</label>
                <input
                  placeholder="+92 300 0000000"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 [&>button]:min-h-11">
                <button
                  type="button"
                  onClick={() => setCreateModalRole(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCreate}
                  className="px-5 py-2 rounded-xl bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold"
                >
                  {savingCreate ? "Creating..." : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editingUser && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-3 backdrop-blur-2xs sm:p-4">
          <div className="bg-white border border-slate-200 max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl p-4 shadow-lg sm:max-h-[calc(100dvh-2rem)] sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-base text-slate-900">
                Edit {editingUser.role === "teacher" ? "Faculty" : "Student"} Account
              </h3>
              <button
                onClick={() => setEditingUser(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateUser} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Full Name <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Email Address <span className="text-rose-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Reset Password (Leave blank to keep unchanged)
                </label>
                <input
                  type="password"
                  placeholder="Enter new password (min 6 chars)"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              {editingUser.role === "teacher" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Department</label>
                    <input
                      value={editDepartment}
                      onChange={(e) => setEditDepartment(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Faculty ID</label>
                    <input
                      value={editEmployeeId}
                      onChange={(e) => setEditEmployeeId(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Roll Number</label>
                    <input
                      value={editRollNo}
                      onChange={(e) => setEditRollNo(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">University</label>
                    <input
                      value={editUniversity}
                      onChange={(e) => setEditUniversity(e.target.value)}
                      className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 [&>button]:min-h-11">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
