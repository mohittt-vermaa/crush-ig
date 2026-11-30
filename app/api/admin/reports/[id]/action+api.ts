import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "../../../../../lib/admin";
import {
  handleRouteError,
  isUuid,
  jsonError,
} from "../../../../../lib/api-helpers";
import { getDb } from "../../../../../lib/db";
import {
  messages,
  moderationActions,
  posts,
  profiles,
  reports,
} from "../../../../../lib/db/schema";

const actionSchema = z.object({
  action: z.enum(["dismiss", "remove_content", "ban_author"]),
});

/**
 * POST /api/admin/reports/:id/action — resolve a report (admins only).
 *
 * - dismiss: mark the report dismissed, content stays.
 * - remove_content: delete the reported post/message — the same row
 *   delete the author's own DELETE performs (FK cascades clear claims,
 *   messages, hearts, and reports on the target, this one included).
 * - ban_author: suspend the target author's profile (banned=true,
 *   enforced in requireUser) AND delete the target content.
 *
 * Everything runs in ONE transaction (re-audit 1.7/3.5), and the
 * moderation_actions audit row is inserted FIRST: deleting the target
 * cascade-deletes the report row itself, so the audit table — whose
 * report_id is deliberately not an FK — is the only durable history
 * of what was done, by whom, to what. Acting on an unknown or
 * already-resolved report returns 409.
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth) return auth.error;
    if (!isUuid(id)) return jsonError(400, "Invalid report id.");

    const { action } = actionSchema.parse(await request.json());
    const db = getDb();

    const outcome = await db.transaction(async (tx) => {
      const [report] = await tx
        .select()
        .from(reports)
        .where(eq(reports.id, id))
        .limit(1);
      if (!report) return { status: 404 as const };
      if (report.status !== "open") {
        return { status: 409 as const, unidentifiable: false };
      }

      // The target's author (needed for ban_author and the audit row).
      let targetAuthorId: string | null = null;
      if (report.postId) {
        const [post] = await tx
          .select({ authorId: posts.authorId })
          .from(posts)
          .where(eq(posts.id, report.postId))
          .limit(1);
        targetAuthorId = post?.authorId ?? null;
      } else if (report.messageId) {
        const [message] = await tx
          .select({ senderId: messages.senderId })
          .from(messages)
          .where(eq(messages.id, report.messageId))
          .limit(1);
        targetAuthorId = message?.senderId ?? null;
      }

      if (action === "ban_author" && !targetAuthorId) {
        return { status: 409 as const, unidentifiable: true };
      }

      // Audit FIRST — before any delete can cascade the report away.
      await tx.insert(moderationActions).values({
        adminUserId: auth.user.id,
        reportId: report.id,
        action,
        targetType: report.postId
          ? "post"
          : report.messageId
            ? "message"
            : null,
        targetId: report.postId ?? report.messageId ?? null,
        targetAuthorId,
      });

      if (action === "dismiss") {
        await tx
          .update(reports)
          .set({ status: "dismissed", resolvedAt: new Date() })
          .where(eq(reports.id, id));
        return { status: 200 as const, result: "dismissed" };
      }

      if (action === "ban_author" && targetAuthorId) {
        await tx
          .update(profiles)
          .set({ banned: true })
          .where(eq(profiles.userId, targetAuthorId));
      }

      if (report.postId) {
        await tx.delete(posts).where(eq(posts.id, report.postId));
      } else if (report.messageId) {
        await tx.delete(messages).where(eq(messages.id, report.messageId));
      }
      // Stamp the resolution if the report row survived the delete
      // (in practice both target kinds cascade it away — the audit
      // row above is the durable record either way).
      await tx
        .update(reports)
        .set({ status: "actioned", resolvedAt: new Date() })
        .where(eq(reports.id, id));
      return { status: 200 as const, result: "actioned" };
    });

    if (outcome.status === 404) {
      return jsonError(404, "That report no longer exists.");
    }
    if (outcome.status === 409) {
      return jsonError(
        409,
        outcome.unidentifiable
          ? "The reported content is already gone, so its author can't be identified."
          : "That report has already been resolved.",
      );
    }
    return Response.json({ ok: true, status: outcome.result });
  } catch (err) {
    return handleRouteError(err);
  }
}
