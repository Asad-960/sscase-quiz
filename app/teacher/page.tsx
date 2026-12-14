"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import type { SubjectRecord, UserProfile } from "@/lib/types";
import {
  createSubjectAction,
  deleteSubjectAction,
  getTeacherWorkspaceAction,
} from "@/app/actions/teacher-subjects";
import {
  BookOpen,
  Plus,
  Copy,
  Check,
  Users,
  FileText,
  ArrowRight,
  LogOut,
  Trash2,
  X,
} from "lucide-react";

export default function TeacherWorkspacePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState("");
  const [teacher, setTeacher] = useState<UserProfile | null>(null);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create Subject Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [courseCode, setCourseCode] = useState("");
  const [title, setTitle] = useState("");
  const [section, setSection] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const loadWorkspace = useCallback(async (token: string) => {
    const res = await getTeacherWorkspaceAction(token);
    if (!res.ok || !res.teacher) {
      router.replace("/");
      return;
    }
    setTeacher(res.teacher);
    setSubjects(res.subjects || []);
  }, [router]);

  useEffect(() => {
    async function init() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        router.replace("/");
        return;
      }

      setAccessToken(session.access_token);
      await loadWorkspace(session.access_token);
      setLoading(false);
    }

    init();
  }, [router, loadWorkspace]);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setCreating(true);
    setErrorMsg("");

    const res = await createSubjectAction(accessToken, {
      course_code: courseCode,
      title,
      section,
      description,
    });

    setCreating(false);
    if (!res.ok) {
      setErrorMsg(res.error || "Failed to create subject.");
      return;
    }

    setShowCreateModal(false);
    setCourseCode("");
    setTitle("");
    setSection("");
    setDescription("");
    await loadWorkspace(accessToken);
  };

  const handleDeleteSubject = async (subj: SubjectRecord) => {
    const confirmed = window.confirm(
      `Delete subject "${subj.title}"? All quizzes and enrollments in this subject will be removed.`
    );
    if (!confirmed) return;

    const res = await deleteSubjectAction(accessToken, subj.id);
    if (!res.ok) {
      alert(res.error || "Failed to delete subject.");
      return;
    }
    setSubjects((prev) => prev.filter((s) => s.id !== subj.id));
  };

  const copyInviteLink = (subj: SubjectRecord) => {
    const url = `${window.location.origin}/join/${subj.invite_code}`;
    navigator.clipboard.writeText(url);
    setCopiedId(subj.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-500 flex items-center justify-center text-sm">
        Loading Faculty Workspace...
      </div>
    );
  }

  return (
    <main className="management-layout min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 flex flex-wrap items-center justify-between gap-2 py-2 sm:gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-950 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight">Quiz @ Case</span>
              <span className="ml-2 hidden text-[11px] font-semibold uppercase sm:inline tracking-wider bg-blue-50 text-blue-950 border border-blue-200 px-2 py-0.5 rounded">
                Faculty Portal
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right">
              <div className="text-xs font-bold text-slate-900">{teacher?.full_name}</div>
              <div className="text-[11px] text-slate-500">
                {teacher?.department || teacher?.email}
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white min-h-11 shrink-0 px-3 py-2 rounded-lg flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-5 sm:py-8 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">My Subjects</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Create subjects, share invitation links with students, and publish course quizzes.
            </p>
          </div>

          <button
            onClick={() => {
              setErrorMsg("");
              setShowCreateModal(true);
            }}
            className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5 min-h-11 justify-center sm:self-start transition"
          >
            <Plus className="w-4 h-4" /> Create New Subject
          </button>
        </div>

        {subjects.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-14 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800">No subjects created yet.</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Create a subject for your course to generate a student invitation link and upload
              assessments.
            </p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5 mt-2"
            >
              <Plus className="w-4 h-4" /> Create First Subject
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {subjects.map((subj) => (
              <div
                key={subj.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-4 [overflow-wrap:anywhere] shadow-2xs"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-xs text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                      {subj.course_code || "COURSE"}
                      {subj.section ? ` • ${subj.section}` : ""}
                    </span>
                    <button
                      onClick={() => handleDeleteSubject(subj)}
                      title="Delete Subject"
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <h2 className="font-bold text-lg text-slate-900 leading-snug">{subj.title}</h2>
                  {subj.description && (
                    <p className="text-xs text-slate-500 line-clamp-2">{subj.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-xs text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      <strong className="text-slate-900">{subj.enrolled_count ?? 0}</strong> Students
                    </span>
                    <span className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400" />
                      <strong className="text-slate-900">{subj.quiz_count ?? 0}</strong> Quizzes
                    </span>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <button
                    onClick={() => copyInviteLink(subj)}
                    className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    {copiedId === subj.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" /> Invitation Link Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy Student Invite Link
                      </>
                    )}
                  </button>

                  <Link
                    href={`/teacher/subjects/${subj.id}`}
                    className="w-full bg-blue-950 hover:bg-blue-900 text-white text-xs font-semibold min-h-11 py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition"
                  >
                    Manage Quizzes &amp; Roster <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CREATE SUBJECT MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-3 backdrop-blur-2xs sm:p-4">
          <div className="bg-white border border-slate-200 max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl p-4 shadow-lg sm:max-h-[calc(100dvh-2rem)] sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-base text-slate-900">Create New Subject</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                aria-label="Close create subject form"
                className="grid size-11 place-items-center text-slate-500 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2.5 rounded-xl">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCreateSubject} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Course Code</label>
                  <input
                    placeholder="CS-301"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Section / Semester
                  </label>
                  <input
                    placeholder="Fall 2026 - Sec A"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Subject Title <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  placeholder="Data Structures & Algorithms"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Course notes or instructions for students..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full border border-slate-300 focus:border-blue-900 focus:outline-none rounded-xl px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 [&>button]:min-h-11">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-blue-950 hover:bg-blue-900 disabled:opacity-40 text-white font-semibold"
                >
                  {creating ? "Creating..." : "Create Subject"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
