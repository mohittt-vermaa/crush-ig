import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { uploads } from "./db/schema";

/**
 * Upload ownership (re-audit 1.8/1.9). Server-only.
 *
 * Two writers keep the `uploads` table complete:
 * - the upload route's onUploadCompleted records each finished upload
 *   with the owner from the token payload;
 * - attachUpload() lazily records a URL the first time it's attached
 *   (covers uploads whose completion callback never landed), with the
 *   attaching user as owner.
 *
 * The ownership rule: if a row exists for a URL and belongs to someone
 * else, attaching it is rejected. A row that exists and is mine is
 * simply marked attached.
 */

type Db = ReturnType<typeof getDb>;

function pathnameOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/^\//, "");
  } catch {
    return url;
  }
}

/** Record a completed upload (unattached). No-op if already tracked. */
export async function recordUpload(
  db: Db,
  userId: string,
  url: string,
  pathname?: string,
): Promise<void> {
  await db
    .insert(uploads)
    .values({ userId, url, pathname: pathname ?? pathnameOf(url) })
    .onConflictDoNothing({ target: uploads.url });
}

/**
 * Attach a media URL on behalf of `userId`. Returns false when the URL
 * is already tracked as another user's upload (the caller 400s);
 * otherwise records/marks the upload as attached and returns true.
 */
export async function attachUpload(
  db: Db,
  userId: string,
  url: string,
): Promise<boolean> {
  const [existing] = await db
    .select()
    .from(uploads)
    .where(eq(uploads.url, url))
    .limit(1);
  if (existing) {
    if (existing.userId !== userId) return false;
    if (!existing.attached) {
      await db
        .update(uploads)
        .set({ attached: true })
        .where(eq(uploads.id, existing.id));
    }
    return true;
  }
  // First time we've seen this URL: claim it for the attaching user.
  // The unique index arbitrates a concurrent claim — re-read after.
  await db
    .insert(uploads)
    .values({ userId, url, pathname: pathnameOf(url), attached: true })
    .onConflictDoNothing({ target: uploads.url });
  const [row] = await db
    .select()
    .from(uploads)
    .where(eq(uploads.url, url))
    .limit(1);
  return row?.userId === userId;
}

/** Every blob URL a user has ever uploaded (attached or not). */
export async function uploadUrlsForUser(
  db: Db,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .select({ url: uploads.url })
    .from(uploads)
    .where(eq(uploads.userId, userId));
  return rows.map((r) => r.url);
}
