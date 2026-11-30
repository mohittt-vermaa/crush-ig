import { safetyProblem } from "./safety";

/**
 * Personal-link username (= profiles.link_slug) rules.
 *
 * A username is the public half of someone's confession link
 * (/c/<username>), so it is held to the same standard as every other
 * public string in the app: URL-safe characters only, no reserved
 * route/app words, and nothing the content safety filter would flag
 * (no phone-number-like digit runs, no handle/link tricks, …).
 *
 * Pure module (no server imports) — the settings UI runs the same
 * check for instant feedback; the API always re-checks on the server.
 */

/** Words that would collide with app routes or imply an official account. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "admin",
  "api",
  "c",
  "inbox",
  "settings",
  "legal",
  "auth",
  "explore",
  "reels",
  "activity",
  "post",
  "chat",
  "story",
  "support",
  "help",
  "crushig",
  "official",
]);

export type SlugValidation =
  | { ok: true; slug: string }
  | { ok: false; message: string };

/**
 * Normalize (trim + lowercase) and validate a candidate username.
 * Returns the normalized slug when valid.
 */
export function validateLinkSlug(raw: string): SlugValidation {
  const slug = raw.trim().toLowerCase();
  if (slug.length < 3 || slug.length > 30) {
    return { ok: false, message: "Usernames are 3–30 characters long." };
  }
  // Hyphens are part of the slug alphabet: every auto-generated slug
  // (slugifyAlias) uses them, e.g. "secret-admirer-1001-c489" — a
  // username the user could never re-type or keep would be broken.
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) {
    return {
      ok: false,
      message:
        "Use only lowercase letters, numbers, dots, underscores and hyphens, starting with a letter or number.",
    };
  }
  if (RESERVED_SLUGS.has(slug)) {
    return { ok: false, message: "That username is reserved — pick another." };
  }
  const problem = safetyProblem(slug);
  if (problem) {
    return { ok: false, message: problem };
  }
  return { ok: true, slug };
}
