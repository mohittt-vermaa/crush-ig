import {
  EMAIL_SENDING_CONFIGURED,
  GOOGLE_SIGN_IN_ENABLED,
} from "../../lib/auth";
import { handleRouteError } from "../../lib/api-helpers";

/**
 * GET /api/auth-config — public capability flags for the auth screens.
 *
 * The client can't see server env vars, so the Log in / Sign up
 * screens ask here which optional flows are actually live:
 * - googleEnabled: Google Cloud credentials are configured and the
 *   social provider is registered (otherwise the Google button shows
 *   a "coming soon" toast instead of starting a doomed OAuth flow).
 * - passwordResetEnabled: transactional email (Brevo) is configured,
 *   so a reset link can really be sent (otherwise the Forgot password
 *   link shows a "coming soon" note).
 * Booleans only — no env values ever leave the server.
 */
export async function GET() {
  try {
    return Response.json({
      googleEnabled: GOOGLE_SIGN_IN_ENABLED,
      passwordResetEnabled: EMAIL_SENDING_CONFIGURED,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
