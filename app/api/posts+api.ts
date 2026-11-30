import { and, desc, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import {
  blockedPeerIds,
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { posts, profiles } from "../../lib/db/schema";
import {
  POST_CATEGORIES,
  POST_KINDS,
  REEL_MOTIONS,
} from "../../lib/db/schema";
import { mediaFields, mediaPairingError } from "../../lib/media-fields";
import { toFeedItems } from "../../lib/post-view";
import { todaysPrompt } from "../../lib/prompts";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";
import { attachUpload } from "../../lib/uploads";
import { storyGradientKeys } from "../../lib/theme";

const createPostSchema = z.object({
  targetLabel: z.string().trim().min(3).max(80),
  context: z.string().trim().min(10).max(500),
  category: z.enum(POST_CATEGORIES).default("other"),
  kind: z.enum(POST_KINDS).default("post"),
  motion: z.enum(REEL_MOTIONS).default("fade"),
  gradientKey: z
    .string()
    .refine((k) => storyGradientKeys.includes(k), "Unknown gradient")
    .optional(),
  // Optional daily prompt the author attached from the composer. The
  // handler only stores it when it equals today's prompt — an arbitrary
  // value is rejected, so the label can never be free-form text.
  promptText: z.string().trim().max(200).optional(),
  // Author-uploaded photo/video (Vercel Blob URL from /api/media/upload).
  ...mediaFields,
});

/** GET /api/posts — the home feed: open confessions only (kind='post';
 * reels live in /api/reels and Explore). Aliases only. */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    const category = new URL(request.url).searchParams.get("category");
    const blocked = await blockedPeerIds(user.id);
    const db = getDb();

    const conditions = [eq(posts.status, "open"), eq(posts.kind, "post")];
    if (category && (POST_CATEGORIES as readonly string[]).includes(category)) {
      conditions.push(eq(posts.category, category as (typeof POST_CATEGORIES)[number]));
    }
    if (blocked.length) conditions.push(notInArray(posts.authorId, blocked));

    const rows = await db
      .select({
        post: posts,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(posts)
      .innerJoin(profiles, eq(profiles.userId, posts.authorId))
      .where(and(...conditions))
      .orderBy(desc(posts.createdAt))
      .limit(100);

    return Response.json({ posts: await toFeedItems(db, user.id, rows) });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** POST /api/posts — create a confession (safety-filtered, rate-limited). */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!await rateLimit(`post:${user.id}`, 5, 60 * 60 * 1000)) {
      return jsonError(429, "You're posting too fast — try again in a bit.");
    }

    const body = createPostSchema.parse(await request.json());
    const pairingError = mediaPairingError(body);
    if (pairingError) return jsonError(400, pairingError);
    assertSafeContent(body.targetLabel, "Who it's about");
    assertSafeContent(body.context, "Your confession");

    // Daily prompt: store only the genuine prompt of the day.
    let promptText: string | null = null;
    if (body.promptText) {
      if (body.promptText !== todaysPrompt()) {
        return jsonError(400, "That's not today's prompt.");
      }
      promptText = body.promptText;
    }

    const db = getDb();
    // Upload ownership (re-audit 1.8): a tracked upload that belongs
    // to someone else can't be attached to my post.
    if (body.mediaUrl && !(await attachUpload(db, user.id, body.mediaUrl))) {
      return jsonError(400, "That file wasn't uploaded by you.");
    }
    const [post] = await db
      .insert(posts)
      .values({
        authorId: user.id,
        targetLabel: body.targetLabel,
        context: body.context,
        category: body.category,
        kind: body.kind,
        motion: body.kind === "reel" ? body.motion : "fade",
        gradientKey:
          body.kind === "reel" ? (body.gradientKey ?? "sunset") : null,
        promptText,
        mediaUrl: body.mediaUrl ?? null,
        mediaType: body.mediaType ?? null,
      })
      .returning();

    return Response.json({ post }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
