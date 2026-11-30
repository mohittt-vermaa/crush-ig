/**
 * Daily confession prompts. One prompt per day, the same for everyone,
 * chosen deterministically from the IST calendar date — no database or
 * admin step involved. The create-post API only ever stores a post's
 * promptText when it equals todaysPrompt() at creation time, so the
 * label on a post card is always a genuine daily prompt, never
 * free-form author text.
 */

export const PROMPTS: string[] = [
  "What's the moment you knew you had a crush?",
  "Describe their smile without using the word 'smile'.",
  "What's the smallest thing they did that you can't forget?",
  "If you could relive one moment with them, which one?",
  "What song will always remind you of them?",
  "What's something you wish you'd said, but didn't?",
  "When did your heart last skip a beat — and why?",
  "What's the first thing you noticed about them?",
  "Describe your crush in exactly three words.",
  "What would you do if you had one hour alone with them?",
  "What's a tiny habit of theirs you secretly love?",
  "When do you miss them the most?",
  "What colour reminds you of them, and why?",
  "What's the bravest thing you've almost done for love?",
  "If your crush was a season, which one would they be?",
  "What's one compliment you wish you could give them?",
  "Describe the perfect accidental meeting with them.",
  "What's the last dream you had about them?",
  "Which place feels empty without them?",
  "What would your first text to them say?",
  "What's something they don't know you noticed?",
  "How does a normal day get better when they're in it?",
  "What's the sweetest thing a stranger ever did that reminded you of them?",
  "If feelings were weather, what's your forecast today?",
  "What's one thing you'd never change about them?",
  "When did you last get butterflies — what happened?",
  "What would you write in a note you'd never send?",
  "What's their superpower over your mood?",
  "Describe your feelings as a movie scene.",
  "What's the kindest thing they've ever done — even by accident?",
  "If you could freeze one look they gave you, which one?",
];

/**
 * Day number for "today" in IST (Asia/Kolkata), independent of the
 * device/server timezone: take the IST calendar date and count days
 * since the Unix epoch in UTC terms.
 */
export function istDayNumber(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const utcMidnight = Date.UTC(get("year"), get("month") - 1, get("day"));
  return Math.floor(utcMidnight / 86_400_000);
}

/** Today's confession prompt (deterministic by IST date). */
export function todaysPrompt(now: Date = new Date()): string {
  const idx =
    ((istDayNumber(now) % PROMPTS.length) + PROMPTS.length) % PROMPTS.length;
  return PROMPTS[idx];
}
