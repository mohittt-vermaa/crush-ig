/**
 * Content safety filter — the server-side enforcement of CrushConfess's
 * consent-first rules. Any user text (post label/context, claim note, chat
 * message) that looks like a phone number, email, address, URL, social
 * handle, or an attempt to find/extract someone's location is rejected.
 *
 * This module is pure (no server imports) so screens can run the same check
 * for instant feedback — but the API always re-checks on the server.
 */

export class SafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafetyError";
  }
}

/**
 * Normalize text before scanning so obfuscation can't slip past the
 * patterns: NFKC folds full-width/compatibility characters (e.g.
 * full-width digits) into their ASCII forms, zero-width characters
 * (often pasted inside phone numbers to break digit runs) are removed,
 * and whitespace runs collapse to single spaces.
 */
function normalizeForScan(text: string): string {
  let out = text;
  try {
    out = out.normalize("NFKC");
  } catch {
    // Older JS engines without normalize(): scan the raw text.
  }
  return out
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Remove separators (spaces, dashes, dots, parens) that sit between
 * digits, so "98 76-54.32 10" collapses into one digit run the phone
 * rule can see. One pass suffices: each digit+separator chunk folds
 * into the digit itself.
 */
function compactDigitRuns(text: string): string {
  return text.replace(/(\d)[\s().\-–—]+/g, "$1");
}

const PHONE_MESSAGE =
  "Phone numbers aren't allowed — keep everything inside the app.";
const LINK_MESSAGE = "Links aren't allowed.";

const RULES: { pattern: RegExp; message: string }[] = [
  {
    pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
    message: "Email addresses aren't allowed — keep everything inside the app.",
  },
  {
    pattern: /(https?:\/\/|www\.)\S+/i,
    message: "Links aren't allowed.",
  },
  {
    pattern: /\b[a-z0-9-]+\.(com|net|org|io|me|co|in|app|dev|xyz)\/\S*/i,
    message: "Links aren't allowed.",
  },
  {
    pattern: /@[A-Za-z0-9_.]{2,}/,
    message: "Social handles / @mentions aren't allowed.",
  },
  {
    // Spelled-out link: "example dot com", "mysite (dot) io"
    pattern:
      /\b[a-z0-9-]+\s*\(?\s*dot\s*\)?\s*(com|net|org|io|me|co|in|app|dev|xyz)\b/i,
    message: LINK_MESSAGE,
  },
  {
    // Spelled-out email: "john at gmail dot com" / "john at gmail.com"
    pattern:
      /\b[a-z0-9._%+-]+\s+(at|@)\s*[a-z0-9-]+\s*(dot|\.)\s*(com|net|org|io|me|co|in)\b/i,
    message: "Email addresses aren't allowed — keep everything inside the app.",
  },
  {
    // Phone number spelled as digit words: "nine eight seven six ..."
    pattern:
      /\b(zero|one|two|three|four|five|six|seven|eight|nine|oh)\b(\s+\b(zero|one|two|three|four|five|six|seven|eight|nine|oh)\b){6,}/i,
    message: PHONE_MESSAGE,
  },
  {
    // 7+ digit runs (with optional +, spaces, dashes, parens) ≈ a phone number
    pattern: /(\+?\d[\s().-]?){7,}\d/,
    message: "Phone numbers aren't allowed — keep everything inside the app.",
  },
  {
    // Street-style address: "221 Baker Street", "12 MG Road", "Flat 4B, ..."
    pattern:
      /\b\d{1,5}\s+[A-Za-z][A-Za-z\s]{0,30}\b(street|st\.|road|rd\.|avenue|ave\.|lane|ln\.|nagar|colony|marg|path)\b/i,
    message: "Addresses aren't allowed.",
  },
  {
    pattern: /\b(flat|apartment|house|room)\s*(no\.?|number)?\s*\d+[A-Za-z]?\b/i,
    message: "Addresses aren't allowed.",
  },
  {
    pattern: /\bpin\s?code\b|\b\d{6}\b/,
    message: "PIN / postal codes aren't allowed.",
  },
  {
    // Location-seeking / doxxing phrasing
    pattern:
      /\b(where\s+(does|do)\s+(she|he|they|you|u)\s+live|home\s+address|exact\s+location|live\s+location|send\s+(me\s+)?(her|his|their|the)\s+location|track\s+(her|him|them)|find\s+(her|his|their)\s+(address|location|number))\b/i,
    message:
      "Asking for someone's location or contact details isn't allowed on Crush IG.",
  },
];

/** First matching rule's message for the text, or null when it's clean. */
function scanProblem(text: string): string | null {
  const normalized = normalizeForScan(text);
  for (const rule of RULES) {
    if (rule.pattern.test(normalized)) return rule.message;
  }
  // Digit runs hidden behind separators/zero-width characters: after
  // compaction, 7+ consecutive digits can only be a phone-style number.
  if (/\d{7,}/.test(compactDigitRuns(normalized))) return PHONE_MESSAGE;
  return null;
}

/** Throws SafetyError with a user-facing message if the text is not allowed. */
export function assertSafeContent(text: string, field = "Text"): void {
  const problem = scanProblem(text);
  if (problem) throw new SafetyError(`${field}: ${problem}`);
}

/** Non-throwing variant for live form feedback. Returns message or null. */
export function safetyProblem(text: string): string | null {
  return scanProblem(text);
}
