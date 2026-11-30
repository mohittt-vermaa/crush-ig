import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  getPalette,
  type AccentKey,
  type Palette,
  type ThemeMode,
} from "./theme";

/**
 * Theme context: mode (dark/light) × accent, persisted across launches
 * (AsyncStorage — localStorage on web, native storage on devices).
 * Defaults to dark/sunset, which is the app's original look, so nothing
 * flashes a different theme before the stored choice loads.
 */

const STORAGE_KEY = "crushig:theme";

interface ThemeChoice {
  mode: ThemeMode;
  accent: AccentKey;
}

export interface ThemeContextValue extends ThemeChoice {
  palette: Palette;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentKey) => void;
}

const DEFAULT_CHOICE: ThemeChoice = { mode: "dark", accent: "sunset" };

const ThemeContext = createContext<ThemeContextValue>({
  ...DEFAULT_CHOICE,
  palette: getPalette(DEFAULT_CHOICE.mode, DEFAULT_CHOICE.accent),
  setMode: () => {},
  setAccent: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<ThemeChoice>(DEFAULT_CHOICE);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (cancelled || !raw) return;
        try {
          const parsed = JSON.parse(raw) as Partial<ThemeChoice>;
          setChoice({
            mode: parsed.mode === "light" ? "light" : "dark",
            accent:
              parsed.accent &&
              ["sunset", "violet", "rose", "ocean", "ember", "mint"].includes(
                parsed.accent,
              )
                ? parsed.accent
                : "sunset",
          });
        } catch {
          // Corrupt stored value — keep defaults.
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = useCallback((next: ThemeChoice) => {
    setChoice(next);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const setMode = useCallback(
    (mode: ThemeMode) => persist({ ...choice, mode }),
    [choice, persist],
  );
  const setAccent = useCallback(
    (accent: AccentKey) => persist({ ...choice, accent }),
    [choice, persist],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      ...choice,
      palette: getPalette(choice.mode, choice.accent),
      setMode,
      setAccent,
    }),
    [choice, setMode, setAccent],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

/** Shorthand when a component only needs colors. */
export function usePalette(): Palette {
  return useContext(ThemeContext).palette;
}
