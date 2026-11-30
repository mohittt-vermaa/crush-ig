import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "../../../../../lib/admin";
import {
  handleRouteError,
  isUuid,
  jsonError,
} from "../../../../../lib/api-helpers";
import { getDb } from "../../../../../lib/db";
import { messages, posts, profiles, reports } from "../../../../../lib/db/schema";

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
 * resolvedAt is stamped on dismiss. For remove/ban the report row
 * itself cascades away with the deleted target (reports FK to posts
 * and messages with onDelete: cascade — the same thing that happens
 * when an author deletes their own reported content), so the queue
 * simply loses the entry; the post-delete stamp below is a no-op then.
 * Acting on an unknown or already-resolved report returns 409.
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth) return auth.error;
    if (!isUuid(id)) return jsonError(400, "Invalid report id.");

    const { action } = actionSchema.parse(await request.json());
    const db = getDb();

    const [report] = await db
      .select()
      .from(reports)
      .where(eq(reports.id, id))
      .limit(1);
    if (!report) return jsonError(404, "That report no longer exists.");
    if (report.status !== "open") {
      return jsonError(409, "That report has already been resolved.");
    }

    if (action === "dismiss") {
      await db
        .update(reports)
        .set({ status: "dismissed", resolvedAt: new Date() })
        .where(eq(reports.id, id));
      return Response.json({ ok: true, status: "dismissed" });
    }

    // remove_content / ban_author both need the target's author.
    let targetAuthorId: string | null = null;
    if (report.postId) {
      const [post] = await db
        .select({ authorId: posts.authorId })
        .from(posts)
        .where(eq(posts.id, report.postId))
        .limit(1);
      targetAuthorId = post?.authorId ?? null;
    } else if (report.messageId) {
      const [message] = await db
        .select({ senderId: messages.senderId })
        .from(messages)
        .where(eq(messages.id, report.messageId))
        .limit(1);
      targetAuthorId = message?.senderId ?? null;
    }

    if (action === "ban_author") {
      if (!targetAuthorId) {
        return jsonError(
          409,
          "The reported content is already gone, so its author can't be identified.",
        );
      }
      await db
        .update(profiles)
        .set({ banned: true })
        .where(eq(profiles.userId, targetAuthorId));
    }

    if (report.postId) {
      await db.delete(posts).where(eq(posts.id, report.postId));
    } else if (report.messageId) {
      await db.delete(messages).where(eq(messages.id, report.messageId));
    }
    // Stamp the resolution if the report row survived the delete (in
    // practice both target kinds cascade it away — see header comment).
    await db
      .update(reports)
      .set({ status: "actioned", resolvedAt: new Date() })
      .where(eq(reports.id, id));
    return Response.json({ ok: true, status: "actioned" });
  } catch (err) {
    return handleRouteError(err);
  }
}
