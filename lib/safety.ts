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

/** Throws SafetyError with a user-facing message if the text is not allowed. */
export function assertSafeContent(text: string, field = "Text"): void {
  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      throw new SafetyError(`${field}: ${rule.message}`);
    }
  }
}

/** Non-throwing variant for live form feedback. Returns message or null. */
export function safetyProblem(text: string): string | null {
  for (const rule of RULES) {
    if (rule.pattern.test(text)) return rule.message;
  }
  return null;
}
