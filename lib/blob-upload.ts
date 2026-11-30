import { upload } from "@vercel/blob/client";

/**
 * The Blob upload TRANSPORT — the one step of media upload that differs
 * per platform. This default implementation (web) uses the official
 * `@vercel/blob/client` upload(): it asks our token route
 * (app/api/media/upload+api.ts, `handleUpload`) for a short-lived
 * client token, then PUTs the bytes straight to Blob storage.
 *
 * The native implementation lives in `blob-upload.native.ts` and speaks
 * the exact same wire protocol with plain fetch — Metro picks it up
 * automatically for iOS/Android. It must never import `@vercel/blob`:
 * that package's client drags in `@vercel/oidc` → `jose` (Node build) →
 * `node:buffer`, which Metro's native bundler cannot resolve.
 *
 * Both implementations share the contract below; `lib/media.ts` is the
 * only caller.
 */

export interface BlobUploadRequest {
  /** Storage pathname, e.g. `media/<ts>-<random>.<ext>` (no user id). */
  pathname: string;
  /** The file bytes (read from the picker's local URI by the caller). */
  body: Blob;
  contentType: string;
  /** Absolute URL of our token route. */
  handleUploadUrl: string;
  /** Extra headers for the token request (session Cookie on native). */
  headers?: Record<string, string>;
  /** Web only: parallel chunked upload for large files. */
  multipart?: boolean;
  /** Web only: upload progress, 0–100. */
  onProgress?: (percent: number) => void;
}

export interface BlobUploadResult {
  /** Public URL of the stored file. */
  url: string;
}

export async function uploadToBlob(
  req: BlobUploadRequest,
): Promise<BlobUploadResult> {
  const blob = await upload(req.pathname, req.body, {
    access: "public",
    handleUploadUrl: req.handleUploadUrl,
    contentType: req.contentType,
    headers: req.headers,
    // Multipart (parallel chunks + retries) for big web uploads.
    multipart: req.multipart ?? false,
    onUploadProgress: req.onProgress
      ? (e) => req.onProgress?.(Math.round(e.percentage))
      : undefined,
  });
  return { url: blob.url };
}
