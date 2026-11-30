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

/**
 * The EXACT public hostname of this project's Blob store
 * (crushig-media, store_lw6RUPAJoVosUW4c). Re-audit 1.8: the old
 * suffix check accepted ANY Vercel Blob store, so a URL from someone
 * else's store passed as "uploaded to Crush IG". An exact host can be
 * overridden with the BLOB_STORE_HOSTNAME env var if the store is
 * ever recreated.
 */
export const DEFAULT_BLOB_HOSTNAME =
  "lw6rupajovosuw4c.public.blob.vercel-storage.com";

export function blobStoreHostname(): string {
  return process.env.BLOB_STORE_HOSTNAME?.trim() || DEFAULT_BLOB_HOSTNAME;
}

export function isBlobMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === blobStoreHostname();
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
