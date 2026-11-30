import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "./db";
import * as schema from "./db/schema";
import { ensureProfile } from "./profile";

/** The one production web origin. */
const PRODUCTION_ORIGIN = "https://crushconfess.vercel.app";

/**
 * Email verification gate (Phase 5C) — OFF by default, deliberately.
 *
 * The combined login ("any email + 8+ char password logs you in, new
 * emails create the account") depends on accounts working immediately,
 * so verification only turns on when the owner explicitly sets BOTH:
 *   EMAIL_VERIFICATION=on  AND  BREVO_API_KEY=<key>
 * (plus BREVO_SENDER_EMAIL = a sender address verified in Brevo).
 * Until then requireEmailVerification stays false and sign-up/sign-in
 * behave exactly as they always have. This const is the single,
 * auditable switch — everything below reads it.
 */
export const EMAIL_VERIFICATION_ENABLED =
  process.env.EMAIL_VERIFICATION === "on" && !!process.env.BREVO_API_KEY;

/**
 * Sends the verification email through Brevo's transactional API.
 * Only ever invoked by Better Auth when EMAIL_VERIFICATION_ENABLED —
 * the early return is belt-and-braces so a stray call can never send
 * mail (or fail sign-up) while the gate is off.
 */
async function sendVerificationEmailViaBrevo(input: {
  user: { email: string };
  url: string;
}): Promise<void> {
  if (!EMAIL_VERIFICATION_ENABLED) return;
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY as string,
      "Content-Type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: {
        email: process.env.BREVO_SENDER_EMAIL,
        name: "Crush IG",
      },
      to: [{ email: input.user.email }],
      subject: "Verify your Crush IG email",
      htmlContent: [
        "<html><body>",
        "<p>Welcome to Crush IG 💌</p>",
        "<p>Tap the link below to verify your email address and finish signing up:</p>",
        `<p><a href="${input.url}">Verify your email</a></p>`,
        "<p>If you didn't create a Crush IG account, you can ignore this email.</p>",
        "</body></html>",
      ].join(""),
    }),
  });
  if (!res.ok) {
    // Surfaced in server logs; Better Auth treats a throw here as a
    // failed send. Log the status only — never the API key.
    console.error(`Brevo verification send failed: HTTP ${res.status}`);
    throw new Error("Could not send the verification email.");
  }
}

/**
 * Better Auth server instance — email/password only.
 *
 * Built per-request (createAuth) so the base URL can follow the incoming
 * request (Expo web previews run on whatever host/port the preview gives
 * them). Trusted origins are NOT derived from the request, though: an
 * arbitrary Host header must never become a trusted origin. The allowlist
 * is the production origin, the configured BETTER_AUTH_URL, the native
 * app schemes (native clients send those, not web origins), and — for
 * local development only — localhost request origins.
 */
export function createAuth(request?: Request) {
  const requestOrigin = request ? new URL(request.url).origin : null;
  const envOrigin = process.env.BETTER_AUTH_URL
    ? new URL(process.env.BETTER_AUTH_URL).origin
    : null;
  const origin =
    envOrigin ?? requestOrigin ?? "http://localhost:8081";

  const trustedOrigins = new Set<string>([
    PRODUCTION_ORIGIN,
    "crushconfess://",
    "exp://*",
  ]);
  if (envOrigin) trustedOrigins.add(envOrigin);
  if (
    requestOrigin &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(requestOrigin)
  ) {
    trustedOrigins.add(requestOrigin);
  }

  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: origin,
    trustedOrigins: [...trustedOrigins],
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      // Email verification is env-gated (EMAIL_VERIFICATION_ENABLED):
      // while off — the default — accounts work immediately (combined
      // log-in/sign-up form: first use of an email creates the account).
      requireEmailVerification: EMAIL_VERIFICATION_ENABLED,
      minPasswordLength: 8,
    },
    emailVerification: {
      // Wired but inert while the gate is off: sendOnSignUp follows the
      // same const, and the sender itself no-ops when disabled.
      sendOnSignUp: EMAIL_VERIFICATION_ENABLED,
      sendVerificationEmail: async ({ user, url }) => {
        await sendVerificationEmailViaBrevo({ user, url });
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (newUser) => {
            // Anonymous alias profile is created at sign-up; the UI only
            // ever shows this alias, never the real name/email.
            await ensureProfile(newUser.id);
          },
        },
      },
    },
    plugins: [expo()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Resolve the signed-in user for an API request, or null. */
export async function getSessionUser(request: Request) {
  const auth = createAuth(request);
  const result = await auth.api.getSession({ headers: request.headers });
  return result?.user ?? null;
}
