/**
 * CrushConfess visual theme — dark, modern, Instagram-style layout language
 * with CrushConfess's own identity: a pink → orange → purple gradient
 * accent. (No Instagram branding, name, or assets are used anywhere.)
 */
export const theme = {
  bg: "#0A0A0A",
  surface: "#161616",
  card: "#161616",
  surfaceAlt: "#1E1E1E",
  primary: "#EC4899",
  primaryDark: "#F472B6",
  text: "#F5F5F5",
  muted: "#A8A8A8",
  border: "#262626",
  error: "#F87171",
  chip: "#1E1E1E",
  onAccent: "#FFFFFF",
  /** Signature gradient: pink → orange → purple. */
  gradient: ["#EC4899", "#F97316", "#8B5CF6"] as const,
};

/** Deterministic gradient pairs (avatars, tiles, rings). */
export const gradientPairs: readonly (readonly [string, string])[] = [
  ["#EC4899", "#8B5CF6"],
  ["#F97316", "#EC4899"],
  ["#8B5CF6", "#3B82F6"],
  ["#F43F5E", "#F97316"],
  ["#10B981", "#3B82F6"],
  ["#F59E0B", "#EF4444"],
  ["#06B6D4", "#8B5CF6"],
  ["#84CC16", "#10B981"],
];

/** Per-category gradient pair for Explore/Profile tiles. */
export const categoryGradients: Record<string, readonly [string, string]> = {
  school: ["#8B5CF6", "#3B82F6"],
  college: ["#EC4899", "#8B5CF6"],
  work: ["#F97316", "#EF4444"],
  social: ["#F59E0B", "#EC4899"],
  online: ["#06B6D4", "#8B5CF6"],
  other: ["#64748B", "#334155"],
};

/** Stable hash → index, so an alias always gets the same gradient. */
export function gradientIndexFor(seed: string, modulo: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % modulo;
}

export function gradientPairFor(seed: string): readonly [string, string] {
  return gradientPairs[gradientIndexFor(seed, gradientPairs.length)];
}

/** Named gradient pairs a story card can use (key stored on the story). */
export const storyGradients: Record<string, readonly [string, string]> = {
  sunset: ["#EC4899", "#F97316"],
  violet: ["#8B5CF6", "#3B82F6"],
  rose: ["#F43F5E", "#EC4899"],
  ocean: ["#06B6D4", "#3B82F6"],
  ember: ["#F59E0B", "#EF4444"],
  mint: ["#10B981", "#06B6D4"],
};

export const storyGradientKeys = Object.keys(
  storyGradients,
) as readonly string[];

export function storyGradientPair(
  key: string | null | undefined,
): readonly [string, string] {
  return (key && storyGradients[key]) || storyGradients.sunset;
}

export const categories = [
  "all",
  "school",
  "college",
  "work",
  "social",
  "online",
  "other",
] as const;

// ---------------------------------------------------------------------------
// Theme system: mode (dark/light) × accent gradient. The palettes below are
// the single source of truth; lib/theme-context.tsx provides the React
// context + persistence, and screens read colors via useTheme(). The static
// `theme` export above remains the dark/sunset default so unconverted
// surfaces keep the original look.
// ---------------------------------------------------------------------------

export type ThemeMode = "dark" | "light";

export type AccentKey =
  | "sunset"
  | "violet"
  | "rose"
  | "ocean"
  | "ember"
  | "mint";

export interface Accent {
  key: AccentKey;
  label: string;
  primary: string;
  primaryDark: string;
  gradient: readonly [string, string, string];
}

/** Accent set — the story-gradient palette, promoted to app accents. */
export const accents: Record<AccentKey, Accent> = {
  sunset: {
    key: "sunset",
    label: "Sunset",
    primary: "#EC4899",
    primaryDark: "#F472B6",
    gradient: ["#EC4899", "#F97316", "#8B5CF6"],
  },
  violet: {
    key: "violet",
    label: "Violet",
    primary: "#8B5CF6",
    primaryDark: "#A78BFA",
    gradient: ["#8B5CF6", "#3B82F6", "#EC4899"],
  },
  rose: {
    key: "rose",
    label: "Rose",
    primary: "#F43F5E",
    primaryDark: "#FB7185",
    gradient: ["#F43F5E", "#EC4899", "#8B5CF6"],
  },
  ocean: {
    key: "ocean",
    label: "Ocean",
    primary: "#0891B2",
    primaryDark: "#22D3EE",
    gradient: ["#06B6D4", "#3B82F6", "#8B5CF6"],
  },
  ember: {
    key: "ember",
    label: "Ember",
    primary: "#D97706",
    primaryDark: "#F59E0B",
    gradient: ["#F59E0B", "#EF4444", "#EC4899"],
  },
  mint: {
    key: "mint",
    label: "Mint",
    primary: "#059669",
    primaryDark: "#34D399",
    gradient: ["#10B981", "#06B6D4", "#3B82F6"],
  },
};

export const accentKeys = Object.keys(accents) as AccentKey[];

export interface Palette {
  bg: string;
  surface: string;
  card: string;
  surfaceAlt: string;
  primary: string;
  primaryDark: string;
  text: string;
  muted: string;
  border: string;
  error: string;
  chip: string;
  onAccent: string;
  gradient: readonly [string, string, string];
}

const darkBase = {
  bg: "#0A0A0A",
  surface: "#161616",
  card: "#161616",
  surfaceAlt: "#1E1E1E",
  text: "#F5F5F5",
  muted: "#A8A8A8",
  border: "#262626",
  error: "#F87171",
  chip: "#1E1E1E",
  onAccent: "#FFFFFF",
};

const lightBase = {
  bg: "#FAFAFA",
  surface: "#FFFFFF",
  card: "#FFFFFF",
  surfaceAlt: "#F0F0F0",
  text: "#111111",
  muted: "#6E6E6E",
  border: "#E3E3E3",
  error: "#DC2626",
  chip: "#F0F0F0",
  onAccent: "#FFFFFF",
};

/** Full palette for a mode + accent. Dark/sunset === the static `theme`. */
export function getPalette(mode: ThemeMode, accentKey: AccentKey): Palette {
  const accent = accents[accentKey] ?? accents.sunset;
  const base = mode === "light" ? lightBase : darkBase;
  return {
    ...base,
    primary: accent.primary,
    primaryDark: accent.primaryDark,
    gradient: accent.gradient,
  };
}
