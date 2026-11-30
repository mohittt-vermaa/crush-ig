import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import {
  INBOX_REACTIONS,
  inboxConfessions,
} from "../../../lib/db/schema";

/**
 * PATCH /api/inbox/:id — mark read/unread, favorite, or react.
 * DELETE /api/inbox/:id — remove the confession (replies cascade).
 * Owner-only: a confession that isn't yours reads as 404.
 */

async function ownConfession(userId: string, id: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(inboxConfessions)
    .where(eq(inboxConfessions.id, id))
    .limit(1);
  if (!row || row.recipientId !== userId) return null;
  return row;
}

const patchSchema = z.object({
  isRead: z.boolean().optional(),
  isFavorite: z.boolean().optional(),
  reaction: z
    .enum(INBOX_REACTIONS as unknown as [string, ...string[]])
    .nullable()
    .optional(),
});

export async function PATCH(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    const existing = await ownConfession(user.id, id);
    if (!existing) return jsonError(404, "That confession no longer exists.");

    const input = patchSchema.parse(await request.json());
    const patch: Partial<{
      isRead: boolean;
      isFavorite: boolean;
      reaction: (typeof INBOX_REACTIONS)[number] | null;
    }> = {};
    if (input.isRead !== undefined) patch.isRead = input.isRead;
    if (input.isFavorite !== undefined) patch.isFavorite = input.isFavorite;
    if (input.reaction !== undefined)
      // zod already restricted this to INBOX_REACTIONS members or null.
      patch.reaction = input.reaction as
        | (typeof INBOX_REACTIONS)[number]
        | null;

    const db = getDb();
    const [updated] = await db
      .update(inboxConfessions)
      .set(patch)
      .where(eq(inboxConfessions.id, id))
      .returning();

    return Response.json({
      confession: {
        id: updated.id,
        body: updated.body,
        reaction: updated.reaction ?? null,
        isRead: updated.isRead,
        isFavorite: updated.isFavorite,
        createdAt: updated.createdAt.toISOString(),
        senderKnown: updated.senderUserId !== null,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    const existing = await ownConfession(user.id, id);
    if (!existing) return jsonError(404, "That confession no longer exists.");

    const db = getDb();
    await db.delete(inboxConfessions).where(eq(inboxConfessions.id, id));
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
