import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  jsonError,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import {
  inboxConfessions,
  inboxReplies,
  profiles,
} from "../../../../lib/db/schema";
import { rateLimit } from "../../../../lib/rate-limit";
import { assertSafeContent } from "../../../../lib/safety";

/**
 * Anonymous sender's thread access: /api/c/reply/<token>.
 * The token is the ONLY credential — we store just its sha256 hash on the
 * confession row, so a database leak never reveals a usable token.
 */

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function confessionByToken(token: string) {
  const db = getDb();
  const [confession] = await db
    .select()
    .from(inboxConfessions)
    .where(eq(inboxConfessions.replyTokenHash, hashToken(token)))
    .limit(1);
  return confession ?? null;
}

export async function GET(_request: Request, { token }: { token: string }) {
  try {
    const confession = await confessionByToken(token);
    if (!confession) {
      return jsonError(404, "This reply link doesn't exist.");
    }
    const db = getDb();
    const [recipient] = await db
      .select({ alias: profiles.alias })
      .from(profiles)
      .where(eq(profiles.userId, confession.recipientId))
      .limit(1);
    const replies = await db
      .select()
      .from(inboxReplies)
      .where(eq(inboxReplies.confessionId, confession.id))
      .orderBy(asc(inboxReplies.createdAt));

    return Response.json({
      alias: recipient?.alias ?? "Unknown alias",
      body: confession.body,
      reaction: confession.reaction ?? null,
      createdAt: confession.createdAt.toISOString(),
      replies: replies.map((r) => ({
        authorRole: r.authorRole,
        body: r.body,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const replySchema = z.object({
  body: z.string().trim().min(1).max(500),
});

export async function POST(request: Request, { token }: { token: string }) {
  try {
    const hash = hashToken(token);
    if (!rateLimit(`c-reply:${hash}`, 20, 60 * 60 * 1000)) {
      return jsonError(429, "Too many replies — try again in a bit.");
    }
    const confession = await confessionByToken(token);
    if (!confession) {
      return jsonError(404, "This reply link doesn't exist.");
    }
    const input = replySchema.parse(await request.json());
    assertSafeContent(input.body, "Your reply");

    const db = getDb();
    const [reply] = await db
      .insert(inboxReplies)
      .values({
        confessionId: confession.id,
        authorRole: "sender",
        body: input.body,
      })
      .returning();

    return Response.json({
      ok: true,
      reply: {
        authorRole: reply.authorRole,
        body: reply.body,
        createdAt: reply.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
