import { z } from "zod";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { feedback } from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";

const feedbackSchema = z.object({
  category: z
    .enum(["general", "bug", "idea", "safety", "other"])
    .default("general"),
  body: z.string().trim().min(3).max(1000),
});

/** POST /api/feedback — store a feedback message from a signed-in user. */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!await rateLimit(`feedback:${user.id}`, 10, 60 * 60 * 1000)) {
      return jsonError(429, "Thanks — that's a lot of feedback for now. Try again later.");
    }

    const input = feedbackSchema.parse(await request.json());
    assertSafeContent(input.body, "Your feedback");

    const db = getDb();
    await db.insert(feedback).values({
      userId: user.id,
      category: input.category,
      body: input.body,
    });

    return Response.json({ ok: true }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
