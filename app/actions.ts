"use server";

export async function verifyCreatorPasscode(input: string): Promise<{ ok: boolean; error?: string }> {
  const expected = process.env.ADMIN_CREATOR_PASSCODE;
  if (!expected) {
    return {
      ok: false,
      error: "ADMIN_CREATOR_PASSCODE is not set in .env.local on the server.",
    };
  }
  if (input.trim() !== expected.trim()) {
    return { ok: false, error: "Invalid Creator Passcode." };
  }
  return { ok: true };
}