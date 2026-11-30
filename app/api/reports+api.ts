import { z } from "zod";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { reports } from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";

const reportSchema = z.object({
  postId: z.string().uuid().optional(),
  messageId: z.string().uuid().optional(),
  reason: z
    .enum([
      "identifying_info",
      "harassment",
      "spam",
      "impersonation",
      "other",
    ])
    .default("other"),
  details: z.string().trim().max(300).optional(),
});

/** POST /api/reports — report a post or message for moderation. */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!rateLimit(`report:${user.id}`, 20, 24 * 60 * 60 * 1000)) {
      return jsonError(429, "Too many reports today.");
    }

    const body = reportSchema.parse(await request.json());
    if (!body.postId && !body.messageId) {
      return jsonError(400, "Report must reference a post or a message.");
    }
    if (body.details) assertSafeContent(body.details, "Details");

    const db = getDb();
    const [report] = await db
      .insert(reports)
      .values({
        reporterId: user.id,
        postId: body.postId ?? null,
        messageId: body.messageId ?? null,
        reason: body.reason,
        details: body.details ?? null,
      })
      .returning();

    return Response.json({ report }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
