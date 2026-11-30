import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  clientIp,
  handleRouteError,
  jsonError,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { user } from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";

const bodySchema = z.object({
  email: z.string().trim().email().max(254),
});

/**
 * POST /api/auth-email {email} → {exists} — account-existence probe
 * for the split Log in flow.
 *
 * Better Auth deliberately returns the same "invalid credentials"
 * error for an unknown email and a wrong password. The Log in screen
 * (split flows, per the owner's request) promises two different,
 * specific messages — "No account with this email — tap Sign up
 * below." vs the wrong-password copy — so after a failed sign-in it
 * asks here which case it's in. This is the same trade-off Instagram
 * makes ("the username you entered doesn't belong to an account").
 * Rate-limited per IP so it can't be used to enumerate at scale.
 */
export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    if (!(await rateLimit(`email-check:${ip}`, 30, 60 * 60 * 1000))) {
      return jsonError(429, "Too many attempts — try again in a bit.");
    }
    const { email } = bodySchema.parse(await request.json());
    const db = getDb();
    const [row] = await db
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = ${email.toLowerCase()}`)
      .limit(1);
    return Response.json({ exists: !!row });
  } catch (err) {
    return handleRouteError(err);
  }
}
