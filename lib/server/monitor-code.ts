import "server-only";

import crypto from "crypto";
import { timingSafeMatch } from "@/lib/server/auth";

export const LEGACY_MONITOR_CODE = "monitor2026";

export function monitorCodeForSave(value: string) {
  const code = value.trim();
  return !code || code === LEGACY_MONITOR_CODE ? crypto.randomBytes(16).toString("hex") : code;
}

export function matchesMonitorCode(input: string | undefined, expected: string | null) {
  const code = expected?.trim();
  return Boolean(code && code !== LEGACY_MONITOR_CODE && typeof input === "string" && timingSafeMatch(input.trim(), code));
}
