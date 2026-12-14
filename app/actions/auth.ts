"use server";

import { cookies, headers } from "next/headers";
import crypto from "crypto";
import type { UserProfile } from "@/lib/types";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  timingSafeMatch,
  signAdminSession,
  checkAdminSession,
  resolveUserFromToken,
} from "@/lib/server/auth";

const RATE_LIMIT_COOKIE_NAME = "quizatcase_admin_rl";

const MAX_LOGIN_ATTEMPTS = 5;

const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

type RateLimitEntry = {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
};

const ipRateLimits = new Map<string, RateLimitEntry>();

export async function loginAsAdmin(passcode: string): Promise<{ ok: boolean; error?: string }> {
  const expectedPasscode = process.env.ADMIN_CREATOR_PASSCODE?.trim();
  if (!expectedPasscode) {
    return {
      ok: false,
      error: "Server authentication is not configured.",
    };
  }

  const now = Date.now();
  const headerStore = await headers();
  const cookieStore = await cookies();

  const forwardedFor = headerStore.get("x-forwarded-for") || "";
  const clientIp = forwardedFor.split(",")[0]?.trim() || headerStore.get("x-real-ip") || "unknown";

  const ipRecord = ipRateLimits.get(clientIp);
  if (ipRecord && ipRecord.lockedUntil > now) {
    const minsLeft = Math.ceil((ipRecord.lockedUntil - now) / 60000);
    return {
      ok: false,
      error: `Too many failed attempts. Access locked for ${minsLeft} minute${minsLeft > 1 ? "s" : ""}.`,
    };
  }

  const rlCookieRaw = cookieStore.get(RATE_LIMIT_COOKIE_NAME)?.value;
  let cookieCount = 0;
  if (rlCookieRaw) {
    const [countStr, lockedUntilStr] = rlCookieRaw.split(":");
    const lockedUntil = Number(lockedUntilStr || 0);
    if (lockedUntil > now) {
      const minsLeft = Math.ceil((lockedUntil - now) / 60000);
      return {
        ok: false,
        error: `Too many failed attempts. Access locked for ${minsLeft} minute${minsLeft > 1 ? "s" : ""}.`,
      };
    }
    cookieCount = Number(countStr || 0);
  }

  const trimmed = typeof passcode === "string" ? passcode.trim() : "";
  const isValid = trimmed.length > 0 && timingSafeMatch(trimmed, expectedPasscode);

  if (!isValid) {
    const currentWindow = ipRecord && now - ipRecord.firstAttemptAt < LOCKOUT_WINDOW_MS &&
      !ipRecord.lockedUntil ? ipRecord : undefined;
    const nextCount = Math.max(currentWindow?.count ?? 0, Number.isFinite(cookieCount) ? cookieCount : 0) + 1;
    const lockedUntil = nextCount >= MAX_LOGIN_ATTEMPTS ? now + LOCKOUT_WINDOW_MS : 0;

    ipRateLimits.set(clientIp, {
      count: nextCount,
      firstAttemptAt: currentWindow?.firstAttemptAt ?? now,
      lockedUntil,
    });

    cookieStore.set(RATE_LIMIT_COOKIE_NAME, `${nextCount}:${lockedUntil}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.ceil(LOCKOUT_WINDOW_MS / 1000),
    });
    await new Promise((resolve) => setTimeout(resolve, 600));

    if (lockedUntil > now) {
      return {
        ok: false,
        error: "Too many failed attempts (5/5). Access locked for 15 minutes.",
      };
    }

    return {
      ok: false,
      error: "Invalid faculty credentials.",
    };
  }

  ipRateLimits.delete(clientIp);
  cookieStore.delete(RATE_LIMIT_COOKIE_NAME);

  const session = `${now + ADMIN_SESSION_TTL_SECONDS * 1000}.${crypto.randomBytes(16).toString("hex")}`;
  cookieStore.set(ADMIN_COOKIE_NAME, `${session}.${signAdminSession(session, expectedPasscode)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });

  return { ok: true };
}

export async function logoutAdmin(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_COOKIE_NAME);
}

export async function verifyTeacherAccountAction(
  accessToken: string
): Promise<{ ok: boolean; profile?: UserProfile; error?: string }> {
  const prof = await resolveUserFromToken(accessToken);
  if (!prof) {
    return { ok: false, error: "Invalid session." };
  }
  if (prof.role !== "teacher") {
    return {
      ok: false,
      error: "Access denied. This sign-in tab is restricted to authorized faculty accounts.",
    };
  }
  return { ok: true, profile: prof };
}

export async function getCurrentUserRoleAction(
  accessToken?: string
): Promise<{ role: "admin" | "teacher" | "student" | null; profile?: UserProfile }> {
  const isAdmin = await checkAdminSession();
  if (isAdmin) return { role: "admin" };

  const prof = await resolveUserFromToken(accessToken);
  if (!prof || prof.role === "admin") return { role: null };
  return { role: prof.role, profile: prof };
}
