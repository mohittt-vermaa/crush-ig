import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";
import { authClient, getBaseUrl } from "./auth-client";
import { uploadToBlob } from "./blob-upload";

/**
 * Client-side media: pick a photo/video from the library and upload it
 * DIRECTLY to Vercel Blob (the bytes never pass through our server —
 * only a short-lived token does, issued by /api/media/upload to
 * signed-in users). The returned blob URL is then saved on the post or
 * story via the normal create APIs.
 */

export type MediaKind = "image" | "video";

export interface PickedMedia {
  uri: string;
  mediaType: MediaKind;
  width?: number;
  height?: number;
  fileSize?: number;
  mimeType?: string;
  fileName?: string | null;
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
};
const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
};

/** Human-readable size problem for a picked file, or null when it fits. */
export function mediaSizeError(media: PickedMedia): string | null {
  if (media.fileSize == null) return null;
  if (media.mediaType === "image" && media.fileSize > MAX_IMAGE_BYTES) {
    return "That photo is over 10 MB — pick a smaller one.";
  }
  if (media.mediaType === "video" && media.fileSize > MAX_VIDEO_BYTES) {
    return "That video is over 100 MB — pick a shorter or smaller one.";
  }
  return null;
}

/**
 * Open the media library and return the picked photo/video (null when
 * the user cancels). Throws an Error with a user-facing message for
 * permission and size problems.
 */
export async function pickMediaFromLibrary(opts?: {
  imagesOnly?: boolean;
}): Promise<PickedMedia | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Allow photo access to add a photo or video.");
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: opts?.imagesOnly ? ["images"] : ["images", "videos"],
    quality: 0.85,
    videoMaxDuration: 180,
  });
  if (result.canceled || !result.assets?.length) return null;

  const asset = result.assets[0];
  const mediaType: MediaKind = asset.type === "video" ? "video" : "image";
  // iOS can hand back formats Blob doesn't accept (HEIC/AVIF stills,
  // MOV videos) when the picker skips transcoding — reject them here
  // with a clear message instead of failing mysteriously at upload.
  const mime = asset.mimeType ?? MIME_BY_EXT[extOf(asset.fileName ?? "")] ?? "";
  if (
    (mediaType === "image" &&
      !["image/jpeg", "image/png", "image/webp"].includes(mime)) ||
    (mediaType === "video" && !["video/mp4", "video/webm"].includes(mime))
  ) {
    throw new Error(
      mediaType === "image"
        ? "That photo format isn't supported — pick a JPG, PNG or WebP."
        : "That video format isn't supported — pick an MP4 or WebM.",
    );
  }

  const media: PickedMedia = {
    uri: asset.uri,
    mediaType,
    width: asset.width,
    height: asset.height,
    fileSize: asset.fileSize,
    mimeType: mime || undefined,
    fileName: asset.fileName,
  };
  const sizeError = mediaSizeError(media);
  if (sizeError) throw new Error(sizeError);
  return media;
}

function extOf(name: string): string {
  const match = /\.([a-z0-9]+)(?:\?.*)?$/i.exec(name);
  return match ? match[1].toLowerCase() : "";
}

/**
 * Upload a picked file to Blob storage and return the fields the create
 * APIs expect. `onProgress` (web) reports 0–100 while bytes are sent.
 */
export async function uploadMedia(
  media: PickedMedia,
  onProgress?: (percent: number) => void,
): Promise<{ mediaUrl: string; mediaType: MediaKind }> {
  const { data } = await authClient.getSession();
  const userId = data?.user?.id;
  if (!userId) throw new Error("Sign in required to upload media.");

  const ext =
    (media.mimeType && EXT_BY_MIME[media.mimeType]) ||
    extOf(media.fileName ?? "") ||
    (media.mediaType === "image" ? "jpg" : "mp4");
  const contentType =
    media.mimeType ?? MIME_BY_EXT[ext] ??
    (media.mediaType === "image" ? "image/jpeg" : "video/mp4");
  // Random, non-identifying pathname: the blob URL is public, so it
  // must never embed the uploader's user id. (userId above is only used
  // to confirm someone is signed in before uploading.)
  const random =
    Math.random().toString(36).slice(2, 12) +
    Math.random().toString(36).slice(2, 12);
  const pathname = `media/${Date.now().toString(36)}-${random}.${ext}`;

  // The picker returns a local URI on every platform; read it into a
  // Blob for the direct-to-Blob upload.
  const body = await (await fetch(media.uri)).blob();
  if (media.mediaType === "image" && body.size > MAX_IMAGE_BYTES) {
    throw new Error("That photo is over 10 MB — pick a smaller one.");
  }
  if (media.mediaType === "video" && body.size > MAX_VIDEO_BYTES) {
    throw new Error("That video is over 100 MB — pick a shorter or smaller one.");
  }

  // On native the session lives in the Better Auth cookie (there is no
  // browser cookie jar), so pass it to the token route explicitly.
  let headers: Record<string, string> | undefined;
  if (Platform.OS !== "web") {
    const cookie = await authClient.getCookie();
    if (cookie) headers = { Cookie: cookie };
  }

  // The transport is platform-split (lib/blob-upload.ts on web,
  // lib/blob-upload.native.ts on native): @vercel/blob/client can't be
  // bundled for native, so native speaks the same protocol with fetch.
  const blob = await uploadToBlob({
    pathname,
    body,
    contentType,
    handleUploadUrl: `${getBaseUrl()}/api/media/upload`,
    headers,
    // Multipart (parallel chunks + retries) for big web uploads.
    multipart: Platform.OS === "web" && body.size > 10 * 1024 * 1024,
    onProgress: Platform.OS === "web" ? onProgress : undefined,
  });

  return { mediaUrl: blob.url, mediaType: media.mediaType };
}
