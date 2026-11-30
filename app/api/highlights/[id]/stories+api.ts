import { and, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import {
  highlights,
  highlightStories,
  stories,
} from "../../../../lib/db/schema";
import { highlightToView } from "../../highlights+api";

const addSchema = z.object({
  storyIds: z.array(z.string().uuid()).min(1).max(50),
});
const removeSchema = z.object({
  storyId: z.string().uuid(),
});

async function loadOwnedHighlight(id: string, userId: string) {
  const db = getDb();
  const [highlight] = await db
    .select()
    .from(highlights)
    .where(eq(highlights.id, id))
    .limit(1);
  if (!highlight) return { error: jsonError(404, "That highlight no longer exists.") } as const;
  if (highlight.userId !== userId) {
    return { error: jsonError(403, "You can only edit your own highlights.") } as const;
  }
  return { highlight } as const;
}

/** POST /api/highlights/:id/stories {storyIds} — add my stories. */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid highlight id.");

    const loaded = await loadOwnedHighlight(id, user.id);
    if ("error" in loaded) return loaded.error;

    const body = addSchema.parse(await request.json());
    const db = getDb();
    const uniqueIds = [...new Set(body.storyIds)];
    const owned = await db
      .select({ id: stories.id })
      .from(stories)
      .where(
        and(eq(stories.authorId, user.id), inArray(stories.id, uniqueIds)),
      );
    if (owned.length !== uniqueIds.length) {
      return jsonError(400, "You can only highlight your own stories.");
    }

    const [maxRow] = await db
      .select({ value: max(highlightStories.position) })
      .from(highlightStories)
      .where(eq(highlightStories.highlightId, id));
    const start = (maxRow?.value ?? -1) + 1;
    await db
      .insert(highlightStories)
      .values(
        uniqueIds.map((storyId, i) => ({
          highlightId: id,
          storyId,
          position: start + i,
        })),
      )
      .onConflictDoNothing();

    return Response.json({
      highlight: await highlightToView(db, user.id, loaded.highlight),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** DELETE /api/highlights/:id/stories {storyId} — remove one story. */
export async function DELETE(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid highlight id.");

    const loaded = await loadOwnedHighlight(id, user.id);
    if ("error" in loaded) return loaded.error;

    const body = removeSchema.parse(await request.json());
    const db = getDb();
    await db
      .delete(highlightStories)
      .where(
        and(
          eq(highlightStories.highlightId, id),
          eq(highlightStories.storyId, body.storyId),
        ),
      );
    return Response.json({
      highlight: await highlightToView(db, user.id, loaded.highlight),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
