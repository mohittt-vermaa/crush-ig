import { getSessionUser } from "./auth";
import { jsonError } from "./api-helpers";

/**
 * Moderation admin gate (Phase 5B).
 *
 * Admins are identified by EMAIL — the one place in the app where an
 * email is used for anything. The allowlist comes from the ADMIN_EMAILS
 * env var (comma-separated, compared case-insensitively, server-side
 * only). The email itself is never returned to any client: /api/my
 * exposes only the derived boolean `isAdmin`.
 */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e: string) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmails().includes(email.toLowerCase());
}

/** Session-scope an admin API request: 401 signed out, 403 non-admin. */
export async function requireAdmin(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return { error: jsonError(401, "Sign in required.") } as const;
  if (!isAdminEmail(user.email)) {
    return { error: jsonError(403, "Admins only.") } as const;
  }
  return { user } as const;
}
