import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../../../lib/api-helpers";
import { getDb } from "../../../../../lib/db";
import {
  pollOptions,
  pollVotes,
  stories,
  storyPolls,
} from "../../../../../lib/db/schema";
import { rateLimit } from "../../../../../lib/rate-limit";
import {
  closeFriendAuthorIds,
  pollViewsForStories,
  storyVisibleTo,
} from "../../../../../lib/story-view";

const voteSchema = z.object({
  optionId: z.string().uuid(),
});

/**
 * POST /api/stories/:id/poll/vote {optionId} — vote in a story poll.
 * One vote per user per poll: a second vote is a 409 (the unique index
 * backs this up). The response carries the now-revealed results.
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!isUuid(id)) return jsonError(400, "Invalid story id.");
    if (!(await rateLimit(`poll-vote:${user.id}`, 60, 60 * 1000))) {
      return jsonError(429, "Too many votes — slow down a moment.");
    }

    const body = voteSchema.parse(await request.json());
    const db = getDb();

    const [story] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, id))
      .limit(1);
    if (!story) return jsonError(404, "That story no longer exists.");
    const cfAuthors = new Set(await closeFriendAuthorIds(db, user.id));
    if (!storyVisibleTo(story, user.id, cfAuthors)) {
      return jsonError(404, "That story no longer exists.");
    }
    if (story.expiresAt <= new Date()) {
      return jsonError(410, "That story has expired.");
    }

    const [poll] = await db
      .select()
      .from(storyPolls)
      .where(eq(storyPolls.storyId, story.id))
      .limit(1);
    if (!poll) return jsonError(404, "That story has no poll.");

    const [option] = await db
      .select()
      .from(pollOptions)
      .where(
        and(
          eq(pollOptions.id, body.optionId),
          eq(pollOptions.pollId, poll.id),
        ),
      )
      .limit(1);
    if (!option) return jsonError(400, "That isn't one of the poll options.");

    const [existing] = await db
      .select({ id: pollVotes.id })
      .from(pollVotes)
      .where(
        and(eq(pollVotes.pollId, poll.id), eq(pollVotes.userId, user.id)),
      )
      .limit(1);
    if (existing) {
      return jsonError(409, "You've already voted in this poll.");
    }

    try {
      await db.insert(pollVotes).values({
        pollId: poll.id,
        optionId: option.id,
        userId: user.id,
      });
    } catch {
      // Unique-index race: a parallel vote landed first.
      return jsonError(409, "You've already voted in this poll.");
    }

    const views = await pollViewsForStories(db, user.id, [story]);
    return Response.json({ poll: views.get(story.id) ?? null });
  } catch (err) {
    return handleRouteError(err);
  }
}
