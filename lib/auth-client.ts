import { expoClient } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

/** Production API origin — the API routes are served from Vercel. */
const PRODUCTION_API_URL = "https://crushconfess.vercel.app";

/**
 * Base URL of the API server (API routes + Better Auth live on one origin).
 * Single resolver used by both the fetch client (lib/api.ts) and the auth
 * client below:
 * - EXPO_PUBLIC_API_URL wins when set (EAS native builds pin it to prod).
 * - Web: same origin as the page.
 * - Native dev (Expo Go / dev client): the Metro host the app loaded from.
 * - Native production (no Metro host): the Vercel deployment.
 */
export function getBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (Platform.OS === "web") {
    // `window` is undefined while this bundle is rendered on the server;
    // the client bundle re-evaluates this in the browser with the real origin.
    if (typeof window !== "undefined") return window.location.origin;
    return "http://localhost:8081";
  }
  const hostUri =
    Constants.expoConfig?.hostUri ?? Constants.manifest2?.extra?.expoClient?.hostUri;
  if (hostUri) return `http://${hostUri}`;
  return PRODUCTION_API_URL;
}

export const authClient = createAuthClient({
  baseURL: getBaseUrl(),
  plugins: [
    expoClient({
      scheme: "crushconfess",
      storagePrefix: "crushconfess",
      storage: SecureStore,
    }),
  ],
});

export const { useSession, signIn, signUp, signOut } = authClient;

export type LoginOutcome =
  | { status: "signed-in" }
  | { status: "wrong-password" }
  /** No account exists for this email (split flows: Log in never creates). */
  | { status: "no-account" }
  /**
   * Email verification is required but this address isn't verified yet
   * (Phase 5C). Only reachable while the server gate
   * (EMAIL_VERIFICATION_ENABLED in lib/auth.ts) is on — with the gate
   * off, sign-in never fails this way, so this outcome never occurs.
   */
  | { status: "email-not-verified" }
  | { status: "error"; message: string };

/** Optional auth flows the server has actually configured (see /api/auth-config). */
export interface AuthConfig {
  googleEnabled: boolean;
  passwordResetEnabled: boolean;
}

/** Capability flags for the auth screens; safe defaults while unknown. */
export async function fetchAuthConfig(): Promise<AuthConfig> {
  try {
    const res = await fetch(`${getBaseUrl()}/api/auth-config`);
    if (!res.ok) throw new Error("config unavailable");
    const data = (await res.json()) as Partial<AuthConfig>;
    return {
      googleEnabled: data.googleEnabled === true,
      passwordResetEnabled: data.passwordResetEnabled === true,
    };
  } catch {
    return { googleEnabled: false, passwordResetEnabled: false };
  }
}

/** True when a Better Auth error is the EMAIL_NOT_VERIFIED 403. */
function isEmailNotVerifiedError(error: unknown): boolean {
  const e = error as
    | { code?: string; status?: number; message?: string }
    | null
    | undefined;
  if (!e) return false;
  if (typeof e.code === "string" && e.code.includes("EMAIL_NOT_VERIFIED")) {
    return true;
  }
  // Fallback if a future client version drops the code: the 403 whose
  // message talks about verification (other sign-in failures are 401).
  return e.status === 403 && /verif/i.test(e.message ?? "");
}

/**
 * Ask the server to send a fresh verification email (Phase 5C). Only
 * meaningful while the server verification gate is on; the sign-in
 * screen only shows the button after an email-not-verified outcome.
 */
export async function resendVerificationEmail(
  email: string,
): Promise<{ ok: boolean; message?: string }> {
  const res = await authClient
    .sendVerificationEmail({ email, callbackURL: "/" })
    .catch(() => null);
  if (res && !res.error) return { ok: true };
  return {
    ok: false,
    message: res?.error?.message ?? "Could not send the email. Try again.",
  };
}

/** Confirm a session cookie actually stuck (see useSessionGate's comment). */
async function sessionEstablished(): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 400));
    const res = await authClient.getSession().catch(() => ({ data: null }));
    if (res.data?.user) return true;
  }
  return false;
}

/**
 * Log in ONLY (split flows — this supersedes the old combined
 * signInOrSignUp at the owner's explicit request): an existing account
 * + its password; nothing is ever created here.
 *
 * Better Auth deliberately returns the same "invalid credentials"
 * error for unknown-email and wrong-password. The two cases carry
 * different promised copy, so after a failed sign-in we ask the
 * rate-limited /api/auth-email probe which case it is. If the probe
 * itself is unreachable we fall back to the wrong-password copy
 * rather than guessing "no account".
 */
export async function signInOnly(
  email: string,
  password: string,
): Promise<LoginOutcome> {
  const inRes = await signIn.email({ email, password }).catch(() => null);
  if (inRes && !inRes.error) {
    return (await sessionEstablished())
      ? { status: "signed-in" }
      : {
          status: "error",
          message: "Signed in, but the session didn't stick. Please retry.",
        };
  }
  // Verification gate on + this email unverified → Better Auth 403s
  // the sign-in with EMAIL_NOT_VERIFIED; that's its own outcome.
  if (inRes?.error && isEmailNotVerifiedError(inRes.error)) {
    return { status: "email-not-verified" };
  }

  try {
    const res = await fetch(`${getBaseUrl()}/api/auth-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (res.ok) {
      const data = (await res.json()) as { exists?: boolean };
      if (data.exists === false) return { status: "no-account" };
    }
  } catch {
    // Probe unreachable — fall through to the wrong-password copy.
  }
  return { status: "wrong-password" };
}

/**
 * Start the Google OAuth flow. Only call when /api/auth-config says
 * googleEnabled — with the provider unregistered the call would just
 * error. On web this redirects the browser through Google and back to
 * /api/auth/callback/google; on native the Expo plugin drives the
 * system browser and returns via the app scheme.
 */
export async function signInWithGoogle(): Promise<void> {
  await signIn.social({ provider: "google", callbackURL: "/" });
}

/**
 * Ask Better Auth to email a password-reset link. Only call when
 * /api/auth-config says passwordResetEnabled (Brevo configured) — the
 * server sender no-ops otherwise, and the UI shows a "coming soon"
 * note instead. Better Auth answers success whether or not the email
 * has an account, so callers show the same neutral confirmation.
 */
export async function requestPasswordResetEmail(
  email: string,
): Promise<{ ok: boolean; message?: string }> {
  const res = await authClient
    .requestPasswordReset({ email, redirectTo: "/" })
    .catch(() => null);
  if (res && !res.error) return { ok: true };
  return {
    ok: false,
    message:
      res?.error?.message ?? "Could not send the reset email. Try again.",
  };
}

type SessionData = NonNullable<ReturnType<typeof useSession>["data"]>;

export type SessionGate =
  | { status: "pending" }
  | { status: "authed"; session: SessionData }
  | { status: "guest" };

/**
 * Session gate for the route guards (app/index.tsx, app/(tabs)/_layout.tsx).
 *
 * Why this exists: `useSession()` reads a cached atom that is populated
 * once on first load. Right after sign-up/sign-in the cookie is already
 * valid, but the atom can still hold the stale "logged out" result from
 * the initial page load — so a guard that trusts the atom alone bounces a
 * just-authenticated user straight back to /auth/sign-in (the sign-up
 * bounce bug). This hook therefore never declares "guest" from the atom
 * alone: when the atom says logged-out and isn't pending, it first makes
 * ONE fresh `getSession()` call (which reads the live cookie) and only
 * redirects to sign-in if that also comes back empty.
 */
export function useSessionGate(): SessionGate {
  const { data: session, isPending } = useSession();
  const [fresh, setFresh] = useState<SessionData | null>(null);
  const [freshSettled, setFreshSettled] = useState(false);
  const checkingRef = useRef(false);

  useEffect(() => {
    if (session) {
      // The atom caught up — forget any earlier fresh-check result.
      if (fresh !== null || freshSettled) {
        setFresh(null);
        setFreshSettled(false);
      }
      checkingRef.current = false;
      return;
    }
    if (isPending || freshSettled || checkingRef.current) return;
    checkingRef.current = true;
    authClient
      .getSession()
      .then(({ data }) => setFresh(data ?? null))
      .catch(() => setFresh(null))
      .finally(() => {
        checkingRef.current = false;
        setFreshSettled(true);
      });
  }, [session, isPending, fresh, freshSettled]);

  if (session) return { status: "authed", session };
  if (isPending || !freshSettled) return { status: "pending" };
  if (fresh) return { status: "authed", session: fresh };
  return { status: "guest" };
}
