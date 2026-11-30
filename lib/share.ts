import { Platform, Share } from "react-native";
import type { FeedPost } from "./api";
import { categoryGradients, storyGradientPair } from "./theme";

/**
 * Sharing helpers for Crush IG confessions.
 *
 * Every function resolves to a ShareOutcome and NEVER fails silently —
 * the caller (ShareActions) always turns the outcome into visible UI
 * feedback (result view / toast). (The old version funnelled everything
 * into Alert.alert, which is a no-op in the web build — taps appeared to
 * do nothing at all.)
 *
 * - sharePost: system share sheet with the post link, falling back to
 *   copying the link.
 * - shareToInstagramStory: renders a 9:16 story card (SVG → PNG on web)
 *   and hands it to the system share sheet so the user can pick
 *   Instagram → Story; if file sharing isn't available the PNG is
 *   downloaded with instructions instead. There is no direct
 *   "post to Instagram" API — the user always confirms in Instagram.
 */

export type ShareOutcome =
  | { status: "shared" }
  | { status: "cancelled" }
  | { status: "copied"; message: string }
  | { status: "downloaded"; message: string }
  | { status: "error"; message: string };

export const SITE_ORIGIN = "https://crushconfess.vercel.app";

export function postUrl(post: Pick<FeedPost, "id">): string {
  return `${SITE_ORIGIN}/post/${post.id}`;
}

type NavWithShare = Navigator & {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
};

function webNavigator(): NavWithShare | null {
  if (Platform.OS !== "web") return null;
  if (typeof navigator === "undefined") return null;
  return navigator as NavWithShare;
}

async function copyLink(url: string): Promise<boolean> {
  const nav = webNavigator();
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(url);
      return true;
    }
  } catch {
    // fall through
  }
  return false;
}

/**
 * Copy an arbitrary link (personal confession link, reply link…).
 * Web: clipboard API. Native: the share sheet (which includes Copy).
 */
export async function copyLinkToClipboard(url: string): Promise<ShareOutcome> {
  if (await copyLink(url)) {
    return { status: "copied", message: "Link copied." };
  }
  if (Platform.OS !== "web") {
    try {
      const result = await Share.share({ message: url });
      return result.action === Share.dismissedAction
        ? { status: "cancelled" }
        : { status: "shared" };
    } catch {
      // fall through to the manual-copy message
    }
  }
  return {
    status: "error",
    message: `Couldn't copy automatically. Copy this link manually: ${url}`,
  };
}

/** Share a confession's link (title + text + URL) or copy it. */
export async function sharePost(post: FeedPost): Promise<ShareOutcome> {
  const url = postUrl(post);
  const text = `“${post.targetLabel}” — a confession on Crush IG`;

  if (Platform.OS !== "web") {
    try {
      const result = await Share.share({ title: "Crush IG", message: `${text} ${url}` });
      return result.action === Share.dismissedAction
        ? { status: "cancelled" }
        : { status: "shared" };
    } catch {
      return {
        status: "error",
        message: `Couldn't open sharing. Copy this link manually: ${url}`,
      };
    }
  }

  const nav = webNavigator();
  if (nav?.share) {
    try {
      await nav.share({ title: "Crush IG", text, url });
      return { status: "shared" };
    } catch (err) {
      // User dismissed the share sheet — not an error worth surfacing.
      if (err instanceof Error && err.name === "AbortError")
        return { status: "cancelled" };
      // Any other failure falls through to the copy fallback below.
    }
  }
  if (await copyLink(url)) {
    return {
      status: "copied",
      message: "Link copied — paste it anywhere to share this confession.",
    };
  }
  return {
    status: "error",
    message: `Couldn't open sharing. Copy this link manually: ${url}`,
  };
}

// ---------------------------------------------------------------------------
// Story card (1080 × 1920 SVG)
// ---------------------------------------------------------------------------

/**
 * Sanitize + XML-escape a user-supplied string for interpolation into the
 * story SVG. Strips characters that are invalid in XML 1.0 outright
 * (control chars — they would make the document ill-formed even escaped),
 * then escapes &, <, >, " and '. Applied to EVERY user-derived string
 * that lands in the markup (label lines, context lines, author alias).
 */
function escapeXml(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Greedy word-wrap using an average glyph width estimate. */
function wrapText(
  text: string,
  fontSize: number,
  maxWidth: number,
  maxLines: number,
): string[] {
  const charsPerLine = Math.max(4, Math.floor(maxWidth / (fontSize * 0.54)));
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= charsPerLine) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines) {
    const consumed = lines.join(" ").split(/\s+/).length;
    if (consumed < words.length) {
      lines[maxLines - 1] = `${lines[maxLines - 1].replace(/…$/, "")}…`;
    }
  }
  return lines;
}

function tspans(lines: string[], x: number, dyFirst: number, dy: number): string {
  return lines
    .map(
      (line, i) =>
        `<tspan x="${x}" dy="${i === 0 ? dyFirst : dy}">${escapeXml(line)}</tspan>`,
    )
    .join("");
}

/** Build the 9:16 story card as an SVG markup string. */
export function buildStorySvg(post: FeedPost): string {
  // A reel's own gradient wins (matches what the user sees in Reels and
  // in the Explore/Profile tiles); plain confessions use their category.
  const [from, to] = post.gradientKey
    ? storyGradientPair(post.gradientKey)
    : (categoryGradients[post.category] ?? categoryGradients.other);
  const labelLines = wrapText(post.targetLabel, 96, 880, 5);
  const contextLines = wrapText(post.context, 54, 880, 7);
  const labelBlockHeight = labelLines.length * 118;
  const labelY = 760 - labelBlockHeight / 2;
  const contextY = labelY + labelBlockHeight + 40;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1920" fill="url(#bg)"/>
  <rect width="1080" height="1920" fill="black" opacity="0.12"/>
  <text x="80" y="150" font-family="Arial, Helvetica, sans-serif" font-size="64" font-weight="800" fill="#ffffff">Crush IG</text>
  <text x="80" y="205" font-family="Arial, Helvetica, sans-serif" font-size="34" fill="#ffffff" opacity="0.85">a confession for…</text>
  <text font-family="Arial, Helvetica, sans-serif" font-size="96" font-weight="800" fill="#ffffff">${tspans(labelLines, 80, labelY, 118)}</text>
  <text font-family="Arial, Helvetica, sans-serif" font-size="54" fill="#ffffff" opacity="0.95">${tspans(contextLines, 80, contextY, 70)}</text>
  <text x="80" y="1690" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">— ${escapeXml(post.authorAlias)}</text>
  <text x="80" y="1805" font-family="Arial, Helvetica, sans-serif" font-size="40" fill="#ffffff" opacity="0.9">Read on Crush IG · crushconfess.vercel.app</text>
</svg>`;
}

const STORY_IMAGE_TIMEOUT_MS = 10_000;

/**
 * Convert the story SVG to a PNG File in the browser. Throws with a
 * descriptive message on any failure (load error, timeout, canvas
 * failure) — callers must surface it, never swallow it.
 */
async function storyPngFile(post: FeedPost): Promise<File> {
  if (Platform.OS !== "web" || typeof document === "undefined") {
    throw new Error("Story images are only available in the web app.");
  }
  const svg = buildStorySvg(post);
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              "The story card took too long to render. Check your connection and try again.",
            ),
          ),
        STORY_IMAGE_TIMEOUT_MS,
      );
      img.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Could not render the story card image."));
      };
    });
    img.src = svgUrl;
    await loaded;

    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create the story image (no canvas).");
    ctx.drawImage(img, 0, 0, 1080, 1920);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (!pngBlob) throw new Error("Could not create the story image file.");
    return new File([pngBlob], "crush-ig-story.png", { type: "image/png" });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Share a confession as an Instagram-Story-ready 9:16 image.
 * Web: shares the PNG file when the browser supports file sharing
 * (the user then picks Instagram → Story); otherwise downloads the PNG
 * and explains the two taps. Native: falls back to link sharing.
 * Always resolves to a ShareOutcome — never throws, never silent.
 */
export async function shareToInstagramStory(
  post: FeedPost,
): Promise<ShareOutcome> {
  if (Platform.OS !== "web") {
    return sharePost(post);
  }
  let file: File;
  try {
    file = await storyPngFile(post);
  } catch (err) {
    return {
      status: "error",
      message:
        err instanceof Error
          ? err.message
          : "Could not create the story image.",
    };
  }
  const nav = webNavigator();
  if (nav?.canShare && nav.share && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: "Crush IG" });
      return { status: "shared" };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError")
        return { status: "cancelled" };
      // Fall through to the download path below.
    }
  }
  // Fallback: download the PNG and tell the user how to post it.
  try {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = "crush-ig-story.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return {
      status: "downloaded",
      message:
        "Story image saved — open Instagram → Your Story → pick the image you just downloaded (crush-ig-story.png).",
    };
  } catch {
    return {
      status: "error",
      message: "Your browser blocked the story image download.",
    };
  }
}
