import { and, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./db/schema";
import {
  closeFriends,
  pollOptions,
  pollVotes,
  stories,
  storyPolls,
} from "./db/schema";

type Db = NodePgDatabase<typeof schema>;
type StoryRow = typeof stories.$inferSelect;

export interface StoryPollOptionView {
  id: string;
  text: string;
  position: number;
  /** Vote count — null while counts are hidden from this viewer. */
  votes: number | null;
  /** Share of votes (0–100) — null while counts are hidden. */
  percent: number | null;
}

export interface StoryPollView {
  id: string;
  question: string;
  options: StoryPollOptionView[];
  /** The viewer's own vote, or null. */
  myVoteOptionId: string | null;
  /** Total votes — null while counts are hidden from this viewer. */
  totalVotes: number | null;
}

/**
 * Author ids whose close-friends list contains the viewer — i.e. the
 * authors whose close-friends stories the viewer is allowed to see.
 */
export async function closeFriendAuthorIds(
  db: Db,
  viewerId: string,
): Promise<string[]> {
  const rows = await db
    .select({ ownerId: closeFriends.ownerId })
    .from(closeFriends)
    .where(eq(closeFriends.friendId, viewerId));
  return rows.map((r) => r.ownerId);
}

/**
 * Whether a story is visible to a viewer under the audience rules:
 * 'everyone' stories are public; 'close_friends' stories only reach
 * their author and the author's close-friends list.
 */
export function storyVisibleTo(
  story: Pick<StoryRow, "authorId" | "audience">,
  viewerId: string,
  cfAuthorIds: Set<string>,
): boolean {
  if (story.audience !== "close_friends") return true;
  return story.authorId === viewerId || cfAuthorIds.has(story.authorId);
}

/**
 * Poll views for a batch of stories, keyed by story id. Vote counts are
 * revealed ONLY to the story's author or to a viewer who has already
 * voted — everyone else sees the question and options with null counts,
 * so results can't be peeked at before voting.
 */
export async function pollViewsForStories(
  db: Db,
  viewerId: string,
  storyRows: Pick<StoryRow, "id" | "authorId">[],
): Promise<Map<string, StoryPollView>> {
  const views = new Map<string, StoryPollView>();
  if (storyRows.length === 0) return views;
  const storyIds = storyRows.map((s) => s.id);
  const authorByStory = new Map(storyRows.map((s) => [s.id, s.authorId]));

  const polls = await db
    .select()
    .from(storyPolls)
    .where(inArray(storyPolls.storyId, storyIds));
  if (polls.length === 0) return views;
  const pollIds = polls.map((p) => p.id);

  const options = await db
    .select()
    .from(pollOptions)
    .where(inArray(pollOptions.pollId, pollIds))
    .orderBy(pollOptions.position);
  const optionsByPoll = new Map<string, typeof options>();
  for (const o of options) {
    const list = optionsByPoll.get(o.pollId) ?? [];
    list.push(o);
    optionsByPoll.set(o.pollId, list);
  }

  const voteCounts = await db
    .select({
      optionId: pollVotes.optionId,
      count: sql<number>`count(*)::int`,
    })
    .from(pollVotes)
    .where(inArray(pollVotes.pollId, pollIds))
    .groupBy(pollVotes.optionId);
  const countByOption = new Map(voteCounts.map((v) => [v.optionId, v.count]));

  const myVotes = await db
    .select({ pollId: pollVotes.pollId, optionId: pollVotes.optionId })
    .from(pollVotes)
    .where(
      and(eq(pollVotes.userId, viewerId), inArray(pollVotes.pollId, pollIds)),
    );
  const myVoteByPoll = new Map(myVotes.map((v) => [v.pollId, v.optionId]));

  for (const poll of polls) {
    const opts = optionsByPoll.get(poll.id) ?? [];
    const myVote = myVoteByPoll.get(poll.id) ?? null;
    const isAuthor = authorByStory.get(poll.storyId) === viewerId;
    const reveal = isAuthor || myVote !== null;
    const total = opts.reduce(
      (sum, o) => sum + (countByOption.get(o.id) ?? 0),
      0,
    );
    views.set(poll.storyId, {
      id: poll.id,
      question: poll.question,
      myVoteOptionId: myVote,
      totalVotes: reveal ? total : null,
      options: opts.map((o) => {
        const votes = countByOption.get(o.id) ?? 0;
        return {
          id: o.id,
          text: o.text,
          position: o.position,
          votes: reveal ? votes : null,
          percent:
            reveal && total > 0 ? Math.round((votes / total) * 100) : reveal ? 0 : null,
        };
      }),
    });
  }
  return views;
}

/** Serialize one story row into the shared API shape. */
export function storyToView(
  story: StoryRow,
  poll: StoryPollView | null,
): {
  id: string;
  text: string;
  gradientKey: string;
  mediaUrl: string | null;
  mediaType: string | null;
  audience: string;
  createdAt: string;
  expiresAt: string;
  poll: StoryPollView | null;
} {
  return {
    id: story.id,
    text: story.text,
    gradientKey: story.gradientKey,
    mediaUrl: story.mediaUrl ?? null,
    mediaType: story.mediaType ?? null,
    audience: story.audience,
    createdAt: story.createdAt.toISOString(),
    expiresAt: story.expiresAt.toISOString(),
    poll,
  };
}
