import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { rateLimit } from "../../../lib/rate-limit";

/**
 * POST /api/media/upload — Vercel Blob client-upload token route.
 *
 * The file bytes go straight from the client to Blob storage (function
 * body limits make server-proxied uploads impossible for video); this
 * route only (a) issues a short-lived, tightly-scoped upload token to
 * signed-in users and (b) receives Blob's upload-completed callback.
 *
 * Token scope: pathnames must live under `media/<the user's id>/`,
 * images ≤10MB are enforced client-side; the token itself caps every
 * upload at 100MB and restricts content types to the media we render.
 */
const ALLOWED_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
];
const MAX_SIZE_IN_BYTES = 100 * 1024 * 1024; // videos; images capped client-side at 10MB

export async function POST(request: Request) {
  try {
    const body = (await request
      .json()
      .catch(() => null)) as HandleUploadBody | null;
    if (!body || typeof body !== "object" || !("type" in body)) {
      return jsonError(400, "Invalid upload request.");
    }

    // Only the token-generation event comes from our own client, so it
    // is the one gated on a session (the upload-completed callback is
    // sent by Vercel's servers and carries no user cookie — handleUpload
    // verifies it against the store token instead).
    if (body.type === "blob.generate-client-token") {
      const auth = await requireUser(request);
      if ("error" in auth) return auth.error;
    }

    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return jsonError(
        500,
        "Media uploads aren't configured on this server yet (missing BLOB_READ_WRITE_TOKEN).",
      );
    }

    try {
      const jsonResponse = await handleUpload({
        body,
        request,
        onBeforeGenerateToken: async (pathname) => {
          const auth = await requireUser(request);
          if ("error" in auth) throw new Error("Sign in required.");
          const { user } = auth;

          if (!pathname.startsWith(`media/${user.id}/`)) {
            throw new Error("Invalid upload path.");
          }
          if (!rateLimit(`media-upload:${user.id}`, 20, 60 * 60 * 1000)) {
            throw new Error("Too many uploads — try again in a bit.");
          }

          return {
            allowedContentTypes: ALLOWED_CONTENT_TYPES,
            maximumSizeInBytes: MAX_SIZE_IN_BYTES,
            tokenPayload: JSON.stringify({ userId: user.id }),
          };
        },
        onUploadCompleted: async () => {
          // Nothing to persist here: the client saves the returned blob
          // URL on the post/story it creates next.
        },
      });
      return Response.json(jsonResponse);
    } catch (err) {
      return jsonError(
        400,
        err instanceof Error ? err.message : "Upload failed.",
      );
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
