import { eq } from "drizzle-orm";
import { getDb } from "./db";
import {
  DEFAULT_NOTIFICATION_PREFS,
  profiles,
  type NotificationPrefs,
} from "./db/schema";

/** Stored prefs merged over defaults (older rows may miss newer keys). */
export function withDefaultPrefs(
  prefs: NotificationPrefs | null | undefined,
): NotificationPrefs {
  return { ...DEFAULT_NOTIFICATION_PREFS, ...(prefs ?? {}) };
}

const ADJECTIVES = [
  "Secret",
  "Silent",
  "Gentle",
  "Hidden",
  "Quiet",
  "Brave",
  "Sweet",
  "Curious",
];
const NOUNS = [
  "Admirer",
  "Dreamer",
  "Poet",
  "Stargazer",
  "Romantic",
  "Hopeless Romantic",
  "Crusader",
  "Confessor",
];

/** e.g. "Secret Admirer #4821" — the only identity anyone ever sees. */
export function generateAlias(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const n = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${a} ${n} #${num}`;
}

/** "Secret Admirer #4821" → "secret-admirer-4821" (URL-safe, ≤ 27 chars). */
export function slugifyAlias(alias: string): string {
  return alias
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 27);
}

function randomSuffix(): string {
  return Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, "0");
}

/** Personal-link slug for an alias: slugified alias + '-' + 4 hex chars. */
export function generateLinkSlug(alias: string): string {
  return `${slugifyAlias(alias)}-${randomSuffix()}`;
}

/** Returns the user's profile, creating it (with a fresh alias) if needed. */
export async function ensureProfile(userId: string) {
  const db = getDb();
  const existing = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  if (existing[0]) return existing[0];

  for (let attempt = 0; attempt < 8; attempt++) {
    const alias = generateAlias();
    let inserted: (typeof profiles.$inferSelect)[] = [];
    try {
      inserted = await db
        .insert(profiles)
        .values({ userId, alias, linkSlug: generateLinkSlug(alias) })
        .onConflictDoNothing({ target: profiles.userId })
        .returning();
    } catch {
      // Alias or slug unique-collision — retry with a fresh pair.
      continue;
    }
    if (inserted[0]) return inserted[0];
    // Either the userId row raced in, or the alias/slug collided — re-read.
    const again = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);
    if (again[0]) return again[0];
  }
  throw new Error("Could not create a profile alias. Please try again.");
}

/**
 * Returns the profile's link slug, generating + persisting one if the row
 * predates slugs (defensive; the 0005 migration backfilled all rows).
 */
export async function ensureLinkSlug(
  profile: typeof profiles.$inferSelect,
): Promise<string> {
  if (profile.linkSlug) return profile.linkSlug;
  const db = getDb();
  for (let attempt = 0; attempt < 8; attempt++) {
    const slug = generateLinkSlug(profile.alias);
    try {
      const updated = await db
        .update(profiles)
        .set({ linkSlug: slug })
        .where(eq(profiles.id, profile.id))
        .returning();
      if (updated[0]?.linkSlug) return updated[0].linkSlug;
    } catch {
      // Slug collision — retry with a new suffix.
      continue;
    }
  }
  throw new Error("Could not create your confession link. Please try again.");
}

export async function getAlias(userId: string): Promise<string> {
  const profile = await ensureProfile(userId);
  return profile.alias;
}
