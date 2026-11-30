import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { messages, posts, reports } from "../../lib/db/schema";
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

/**
 * POST /api/reports — report a post or a message for moderation.
 * Exactly ONE target per report; the target must exist; a second report
 * by the same user on the same target is rejected as a duplicate.
 * (Reports land in the admin moderation queue — see app/admin.tsx.)
 */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!(await rateLimit(`report:${user.id}`, 20, 24 * 60 * 60 * 1000))) {
      return jsonError(429, "Too many reports today.");
    }

    const body = reportSchema.parse(await request.json());
    const targetCount = (body.postId ? 1 : 0) + (body.messageId ? 1 : 0);
    if (targetCount !== 1) {
      return jsonError(
        400,
        "Report must reference exactly one post or message.",
      );
    }
    if (body.details) assertSafeContent(body.details, "Details");

    const db = getDb();

    // The target must actually exist.
    if (body.postId) {
      const [post] = await db
        .select({ id: posts.id })
        .from(posts)
        .where(eq(posts.id, body.postId))
        .limit(1);
      if (!post) return jsonError(404, "That post no longer exists.");
    } else {
      const [message] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.id, body.messageId!))
        .limit(1);
      if (!message) return jsonError(404, "That message no longer exists.");
    }

    // One report per user per target.
    const [duplicate] = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, user.id),
          body.postId
            ? eq(reports.postId, body.postId)
            : eq(reports.messageId, body.messageId!),
        ),
      )
      .limit(1);
    if (duplicate) {
      return jsonError(409, "You've already reported this.");
    }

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
