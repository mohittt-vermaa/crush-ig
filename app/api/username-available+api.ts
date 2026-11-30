import { eq } from "drizzle-orm";
import {
  handleRouteError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { profiles } from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";
import { validateLinkSlug } from "../../lib/username";

/**
 * GET /api/username-available?slug=<candidate> — live availability check
 * for the username editor. Runs the exact same validation as
 * PATCH /api/my (format, reserved words, safety filter) plus the
 * uniqueness lookup, so what the UI promises is what saving will do.
 * Your own current slug counts as available (saving it is a no-op).
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;

    if (!await rateLimit(`username-check:${user.id}`, 60, 60 * 1000)) {
      return Response.json({
        available: false,
        reason: "Checking too fast — wait a moment.",
      });
    }

    const raw = new URL(request.url).searchParams.get("slug") ?? "";
    const check = validateLinkSlug(raw);
    if (!check.ok) {
      return Response.json({ available: false, reason: check.message });
    }
    if (check.slug === profile.linkSlug) {
      return Response.json({ available: true, current: true });
    }

    const db = getDb();
    const [taken] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.linkSlug, check.slug))
      .limit(1);
    if (taken) {
      return Response.json({
        available: false,
        reason: "That username is taken — try another.",
      });
    }
    return Response.json({ available: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
