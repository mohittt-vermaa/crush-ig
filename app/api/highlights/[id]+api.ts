import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { highlights, profiles } from "../../../lib/db/schema";
import { assertSafeContent } from "../../../lib/safety";
import { highlightToView } from "../highlights+api";

const renameSchema = z.object({
  title: z.string().trim().min(1).max(60),
});

async function loadHighlight(id: string) {
  const db = getDb();
  const [highlight] = await db
    .select()
    .from(highlights)
    .where(eq(highlights.id, id))
    .limit(1);
  return highlight ?? null;
}

/** GET /api/highlights/:id — one highlight with its stories. */
export async function GET(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid highlight id.");

    const highlight = await loadHighlight(id);
    if (!highlight) return jsonError(404, "That highlight no longer exists.");

    const db = getDb();
    const [owner] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, highlight.userId))
      .limit(1);
    const view = await highlightToView(db, user.id, highlight);
    return Response.json({
      highlight: view,
      owner: {
        alias: owner?.alias ?? "Someone",
        avatarUrl: owner?.avatarUrl ?? null,
        isMine: highlight.userId === user.id,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** PATCH /api/highlights/:id {title} — rename my highlight. */
export async function PATCH(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid highlight id.");

    const body = renameSchema.parse(await request.json());
    assertSafeContent(body.title, "Highlight title");

    const highlight = await loadHighlight(id);
    if (!highlight) return jsonError(404, "That highlight no longer exists.");
    if (highlight.userId !== user.id) {
      return jsonError(403, "You can only edit your own highlights.");
    }

    const db = getDb();
    const [updated] = await db
      .update(highlights)
      .set({ title: body.title })
      .where(eq(highlights.id, id))
      .returning();
    return Response.json({
      highlight: await highlightToView(db, user.id, updated),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** DELETE /api/highlights/:id — delete my highlight (stories survive). */
export async function DELETE(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid highlight id.");

    const highlight = await loadHighlight(id);
    if (!highlight) return jsonError(404, "That highlight no longer exists.");
    if (highlight.userId !== user.id) {
      return jsonError(403, "You can only delete your own highlights.");
    }

    const db = getDb();
    await db.delete(highlights).where(eq(highlights.id, id));
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
