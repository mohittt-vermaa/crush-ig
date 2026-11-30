import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "./db";
import * as schema from "./db/schema";
import { ensureProfile } from "./profile";

/**
 * Better Auth server instance — email/password only.
 *
 * Built per-request (createAuth) so cookies and trusted origins are derived
 * from the incoming request instead of a hardcoded host: Expo web previews
 * run on whatever host/port the preview gives them, plus the native app
 * scheme "crushconfess://".
 */
export function createAuth(request?: Request) {
  const origin = request
    ? new URL(request.url).origin
    : (process.env.BETTER_AUTH_URL ?? "http://localhost:8081");

  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: origin,
    trustedOrigins: [origin, "crushconfess://", "exp://*"],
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
      // No email verification — accounts work immediately (combined
      // log-in/sign-up form: first use of an email creates the account).
      requireEmailVerification: false,
      minPasswordLength: 8,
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
