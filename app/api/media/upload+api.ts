import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { rateLimit } from "../../../lib/rate-limit";
import { recordUpload } from "../../../lib/uploads";

/**
 * POST /api/media/upload — Vercel Blob client-upload token route.
 *
 * The file bytes go straight from the client to Blob storage (function
 * body limits make server-proxied uploads impossible for video); this
 * route only (a) issues a short-lived, tightly-scoped upload token to
 * signed-in users and (b) receives Blob's upload-completed callback.
 *
 * Token scope is enforced HERE, server-side, per file kind (derived from
 * the pathname extension the client picked): images get image content
 * types only and a 10 MB cap; videos get video content types only and a
 * 100 MB cap. Pathnames are `media/<random>.<ext>` — deliberately NOT
 * namespaced by user id, so a public media URL never leaks the
 * uploader's internal id (ownership lives in the token payload and in
 * the DB rows that reference the URL).
 */
const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_CONTENT_TYPES = ["video/mp4", "video/webm"];
const IMAGE_EXTS = ["jpg", "jpeg", "png", "webp"];
const VIDEO_EXTS = ["mp4", "webm"];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const PATHNAME_PATTERN = /^media\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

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

          if (!PATHNAME_PATTERN.test(pathname)) {
            throw new Error("Invalid upload path.");
          }
          const ext = pathname.split(".").pop()?.toLowerCase() ?? "";
          const isImage = IMAGE_EXTS.includes(ext);
          const isVideo = VIDEO_EXTS.includes(ext);
          if (!isImage && !isVideo) {
            throw new Error("Unsupported file type.");
          }
          if (!(await rateLimit(`media-upload:${user.id}`, 20, 60 * 60 * 1000))) {
            throw new Error("Too many uploads — try again in a bit.");
          }

          return {
            allowedContentTypes: isImage
              ? IMAGE_CONTENT_TYPES
              : VIDEO_CONTENT_TYPES,
            maximumSizeInBytes: isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES,
            tokenPayload: JSON.stringify({ userId: user.id }),
          };
        },
        onUploadCompleted: async ({ blob, tokenPayload }) => {
          // Persist upload ownership (re-audit 1.8/1.9): the token
          // payload carries the uploader's user id, so every finished
          // upload is attributable — attach-time checks and account
          // deletion both read this table. A failure here must not
          // fail the callback (Vercel would retry it); attachUpload()
          // lazily backfills any row this misses.
          try {
            const payload = tokenPayload
              ? (JSON.parse(tokenPayload) as { userId?: string })
              : {};
            if (payload.userId) {
              await recordUpload(getDb(), payload.userId, blob.url, blob.pathname);
            }
          } catch (err) {
            console.error("Failed to record upload ownership:", err);
          }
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
