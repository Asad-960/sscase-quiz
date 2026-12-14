import "server-only";

import { cookies } from "next/headers";
import crypto from "crypto";
import type { UserProfile } from "@/lib/types";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const ADMIN_COOKIE_NAME = "quizatcase_admin_session";

export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value).digest();
}

export function timingSafeMatch(input: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256(input), sha256(expected));
}

export function signAdminSession(session: string, passcode: string) {
  return crypto.createHmac("sha256", passcode).update(`quizatcase:admin:${session}`).digest("hex");
}

export async function checkAdminSession(): Promise<boolean> {
  const passcode = process.env.ADMIN_CREATOR_PASSCODE?.trim();
  if (!passcode) return false;

  const cookieStore = await cookies();
  const current = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!current || !/^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(current)) return false;

  const [expiresAt, nonce, signature] = current.split(".");
  return Number(expiresAt) > Date.now() &&
    timingSafeMatch(signature, signAdminSession(`${expiresAt}.${nonce}`, passcode));
}

export async function resolveUserFromToken(accessToken?: string): Promise<UserProfile | null> {
  if (!accessToken) return null;
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(accessToken);
  if (authErr || !authData?.user) return null;

  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("*")
    .eq("id", authData.user.id)
    .single();

  return (prof as UserProfile) || null;
}

export async function resolveStudent(accessToken: string) {
  const profile = await resolveUserFromToken(accessToken);
  return profile?.role === "student" ? profile : null;
}

export async function authorizeTeacherOrAdmin(accessToken?: string): Promise<{
  isAdmin: boolean;
  teacher: UserProfile | null;
}> {
  const isAdmin = await checkAdminSession();
  if (isAdmin) return { isAdmin: true, teacher: null };

  const prof = await resolveUserFromToken(accessToken);
  if (prof && prof.role === "teacher") {
    return { isAdmin: false, teacher: prof };
  }
  return { isAdmin: false, teacher: null };
}
