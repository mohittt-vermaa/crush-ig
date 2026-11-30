import { z } from "zod";
import { MEDIA_TYPES } from "./db/schema";

/**
 * Shared validation for author-uploaded media on posts and stories.
 *
 * A media URL is only ever accepted if it points at OUR Vercel Blob
 * store (uploads go through /api/media/upload, which is session-gated) —
 * arbitrary external image/video URLs are rejected, so media can't be
 * used to hot-link or embed third-party content. `mediaType` must be
 * present if and only if `mediaUrl` is.
 */
export const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

export function isBlobMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(BLOB_HOST_SUFFIX);
  } catch {
    return false;
  }
}

export const mediaUrlSchema = z
  .string()
  .refine(isBlobMediaUrl, "Media must be a file uploaded to Crush IG.");

export const mediaTypeSchema = z.enum(MEDIA_TYPES);

/** Zod fields to spread into a create-schema object. */
export const mediaFields = {
  mediaUrl: mediaUrlSchema.optional(),
  mediaType: mediaTypeSchema.optional(),
};

/**
 * Pairing rule for a parsed create body: mediaUrl and mediaType come
 * together or not at all. Returns an error message, or null when valid.
 */
export function mediaPairingError(body: {
  mediaUrl?: string;
  mediaType?: string;
}): string | null {
  if (body.mediaUrl && !body.mediaType)
    return "mediaType is required when mediaUrl is provided.";
  if (!body.mediaUrl && body.mediaType)
    return "mediaUrl is required when mediaType is provided.";
  return null;
}
