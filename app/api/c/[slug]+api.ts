import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  clientIp,
  handleRouteError,
  isBlockedEitherWay,
  jsonError,
} from "../../../lib/api-helpers";
import { getSessionUser } from "../../../lib/auth";
import { getDb } from "../../../lib/db";
import { inboxConfessions, profiles } from "../../../lib/db/schema";
import { rateLimit } from "../../../lib/rate-limit";
import { assertSafeContent } from "../../../lib/safety";
import {
  gradientIndexFor,
  storyGradientKeys,
} from "../../../lib/theme";

/**
 * Public personal confession link: /c/<slug>.
 *
 * GET  — the recipient's public card (alias + bio + a stable gradient).
 *        404 when the slug is unknown OR the link is switched off, so a
 *        disabled link is indistinguishable from a nonexistent one.
 * POST — send an anonymous confession to that inbox. Logged-out senders
 *        get a reply token (only its sha256 hash is stored) that lets
 *        them read/reply to the thread at /c/reply/<token>. A logged-in
 *        sender's id is stored for block-filtering only — never exposed.
 */

async function profileBySlug(slug: string) {
  const db = getDb();
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.linkSlug, slug))
    .limit(1);
  return profile ?? null;
}

export async function GET(_request: Request, { slug }: { slug: string }) {
  try {
    const profile = await profileBySlug(slug);
    if (!profile || !profile.linkEnabled) {
      return jsonError(404, "This confession link doesn't exist.");
    }
    return Response.json({
      alias: profile.alias,
      avatarUrl: profile.avatarUrl ?? null,
      bio: profile.bio ?? null,
      gradientKey:
        storyGradientKeys[
          gradientIndexFor(profile.alias, storyGradientKeys.length)
        ],
      linkEnabled: true,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const sendSchema = z.object({
  body: z.string().trim().min(3).max(500),
  // Honeypot: real users never fill this (it's hidden in the UI). Bots
  // that do get a fake success and nothing is stored.
  website: z.string().optional(),
});

export async function POST(request: Request, { slug }: { slug: string }) {
  try {
    const input = sendSchema.parse(await request.json());

    // Honeypot tripped — pretend success, store nothing.
    if (input.website && input.website.trim().length > 0) {
      return Response.json({ ok: true });
    }

    const ip = clientIp(request);
    if (!await rateLimit(`c-ip:${ip}`, 10, 60 * 60 * 1000)) {
      return jsonError(429, "Too many messages — try again in a bit.");
    }

    // Existence BEFORE the per-slug limiter (re-audit 1.5): a made-up
    // slug must 404 without minting a rate_limits row — otherwise
    // anyone can grow the table without limit using random slugs.
    const profile = await profileBySlug(slug);
    // Same 404 as GET (and as an unknown slug): a turned-off link is
    // indistinguishable from a nonexistent one.
    if (!profile || !profile.linkEnabled) {
      return jsonError(404, "This confession link doesn't exist.");
    }
    if (!await rateLimit(`c-slug:${slug}`, 30, 60 * 60 * 1000)) {
      return jsonError(429, "This inbox is getting a lot of messages — try again later.");
    }

    assertSafeContent(input.body, "Your confession");

    const sender = await getSessionUser(request).catch(() => null);

    // If either side has blocked the other, accept silently, store nothing.
    if (sender && sender.id !== profile.userId) {
      if (await isBlockedEitherWay(profile.userId, sender.id)) {
        return Response.json({ ok: true });
      }
    }

    const db = getDb();
    if (sender) {
      await db.insert(inboxConfessions).values({
        recipientId: profile.userId,
        senderUserId: sender.id,
        body: input.body,
      });
      return Response.json({ ok: true });
    }

    const replyToken = randomBytes(32).toString("hex");
    const replyTokenHash = createHash("sha256")
      .update(replyToken)
      .digest("hex");
    await db.insert(inboxConfessions).values({
      recipientId: profile.userId,
      replyTokenHash,
      // The reply link is a bearer credential — it dies 30 days after
      // the confession is sent (enforced in /api/c/reply/<token>).
      replyTokenExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      body: input.body,
    });
    return Response.json({ ok: true, replyToken });
  } catch (err) {
    return handleRouteError(err);
  }
}
