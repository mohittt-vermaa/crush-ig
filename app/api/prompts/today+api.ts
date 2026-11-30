import { handleRouteError, requireUser } from "../../../lib/api-helpers";
import { todaysPrompt } from "../../../lib/prompts";

/** GET /api/prompts/today — today's confession prompt (IST date). */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    return Response.json({ prompt: todaysPrompt() });
  } catch (err) {
    return handleRouteError(err);
  }
}
