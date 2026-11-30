import { desc, eq } from "drizzle-orm";
import { requireAdmin } from "../../../lib/admin";
import { handleRouteError, jsonError } from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import {
  messages,
  posts,
  profiles,
  reports,
  REPORT_STATUSES,
  type ReportStatus,
} from "../../../lib/db/schema";

const PREVIEW_LENGTH = 140;

function snippet(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > PREVIEW_LENGTH
    ? `${clean.slice(0, PREVIEW_LENGTH)}…`
    : clean;
}

/**
 * GET /api/admin/reports?status=open|dismissed|actioned|all
 *
 * The moderation queue (admins only — see lib/admin.ts). Newest first,
 * max 100. Aliases only: reporter alias, target author alias, and a
 * short preview of the reported content ("content already removed"
 * when the target row is gone — note a deleted post/message cascades
 * its reports away too, so that case is mostly a defensive fallback).
 */
export async function GET(request: Request) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth) return auth.error;

    const statusParam =
      new URL(request.url).searchParams.get("status") ?? "open";
    if (
      statusParam !== "all" &&
      !(REPORT_STATUSES as readonly string[]).includes(statusParam)
    ) {
      return jsonError(400, "Unknown report status filter.");
    }

    const db = getDb();
    const rows = await db
      .select({ report: reports, reporterAlias: profiles.alias })
      .from(reports)
      .innerJoin(profiles, eq(profiles.userId, reports.reporterId))
      .where(
        statusParam === "all"
          ? undefined
          : eq(reports.status, statusParam as ReportStatus),
      )
      .orderBy(desc(reports.createdAt))
      .limit(100);

    const items = [];
    for (const { report, reporterAlias } of rows) {
      let targetPreview = "content already removed";
      let targetAuthorAlias: string | null = null;
      if (report.postId) {
        const [post] = await db
          .select({
            context: posts.context,
            targetLabel: posts.targetLabel,
            authorAlias: profiles.alias,
          })
          .from(posts)
          .innerJoin(profiles, eq(profiles.userId, posts.authorId))
          .where(eq(posts.id, report.postId))
          .limit(1);
        if (post) {
          targetPreview = snippet(`${post.targetLabel} — ${post.context}`);
          targetAuthorAlias = post.authorAlias;
        }
      } else if (report.messageId) {
        const [message] = await db
          .select({ body: messages.body, authorAlias: profiles.alias })
          .from(messages)
          .innerJoin(profiles, eq(profiles.userId, messages.senderId))
          .where(eq(messages.id, report.messageId))
          .limit(1);
        if (message) {
          targetPreview = snippet(message.body);
          targetAuthorAlias = message.authorAlias;
        }
      }
      items.push({
        id: report.id,
        reason: report.reason,
        details: report.details ?? null,
        status: report.status,
        createdAt: report.createdAt.toISOString(),
        resolvedAt: report.resolvedAt?.toISOString() ?? null,
        reporterAlias,
        targetType: report.postId ? ("post" as const) : ("message" as const),
        targetId: (report.postId ?? report.messageId) as string,
        targetPreview,
        targetAuthorAlias,
      });
    }

    return Response.json({ reports: items });
  } catch (err) {
    return handleRouteError(err);
  }
}
