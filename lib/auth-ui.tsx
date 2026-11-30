import { Link } from "expo-router";
import { useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glyph, GradientView } from "./components";
import { usePalette } from "./theme-context";
import type { Palette } from "./theme";

/**
 * Shared visual language for the auth screens: centered card (max-width on
 * web), gradient logo badge + wordmark, labelled inputs with focus rings,
 * a gradient primary button that only "lights up" when the form is valid,
 * a bottom switch strip (Log in ⇄ Sign up) and small legal footer links.
 * Crush IG's own branding throughout.
 */

export function AuthShell({
  subtitle,
  children,
  switchPrompt,
  switchLabel,
  switchHref,
}: {
  subtitle: string;
  children: ReactNode;
  switchPrompt: string;
  switchLabel: string;
  switchHref: "/auth/sign-in" | "/auth/sign-up";
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={[
        styles.scrollContent,
        // Keep the card clear of the status bar / nav bar when the
        // content is taller than the viewport (small screens, keyboard
        // open). Insets are ~0 on web.
        { paddingTop: 20 + insets.top, paddingBottom: 20 + insets.bottom },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={[
          styles.card,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <View style={styles.logoBlock}>
          <GradientView colors={palette.gradient} style={styles.logoBadge}>
            <Glyph name="heart" size={30} color="#fff" filled />
          </GradientView>
          <Text style={[styles.wordmark, { color: palette.text }]}>
            Crush IG
          </Text>
          <Text style={[styles.subtitle, { color: palette.muted }]}>
            {subtitle}
          </Text>
        </View>
        {children}
      </View>

      <View
        style={[
          styles.switchCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.switchText, { color: palette.muted }]}>
          {switchPrompt}{" "}
          <Link
            href={switchHref}
            style={[styles.switchLink, { color: palette.primaryDark }]}
          >
            {switchLabel}
          </Link>
        </Text>
      </View>

      <View style={styles.footer}>
        <Link
          href="/legal/privacy"
          style={[styles.footerLink, { color: palette.muted }]}
        >
          Privacy
        </Link>
        <Text style={[styles.footerDot, { color: palette.muted }]}>·</Text>
        <Link
          href="/legal/terms"
          style={[styles.footerLink, { color: palette.muted }]}
        >
          Terms
        </Link>
      </View>
    </ScrollView>
  );
}

export function AuthField({
  label,
  palette,
  error,
  ...props
}: TextInputProps & {
  label: string;
  palette: Palette;
  /** Inline validation message rendered under the field. */
  error?: string | null;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: palette.muted }]}>
        {label}
      </Text>
      <TextInput
        {...props}
        placeholderTextColor={palette.muted}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        style={[
          styles.input,
          {
            backgroundColor: palette.surfaceAlt,
            borderColor: error
              ? palette.error
              : focused
                ? palette.primary
                : palette.border,
            color: palette.text,
          },
        ]}
      />
      {error ? (
        <Text style={[styles.fieldError, { color: palette.error }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function AuthButton({
  label,
  busyLabel,
  busy,
  enabled,
  onPress,
  palette,
}: {
  label: string;
  busyLabel: string;
  busy: boolean;
  enabled: boolean;
  onPress: () => void;
  palette: Palette;
}) {
  const active = enabled && !busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={!active}
      style={styles.buttonOuter}
      accessibilityRole="button"
      accessibilityState={{ disabled: !active, busy }}
    >
      {active || busy ? (
        <GradientView
          colors={palette.gradient}
          style={[styles.button, busy && styles.buttonBusy]}
        >
          <Text style={styles.buttonText}>{busy ? busyLabel : label}</Text>
        </GradientView>
      ) : (
        <View
          style={[
            styles.button,
            {
              backgroundColor: palette.surfaceAlt,
              borderColor: palette.border,
              borderWidth: 1,
            },
          ]}
        >
          <Text style={[styles.buttonText, { color: palette.muted }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    gap: 12,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 24,
    gap: 14,
  },
  logoBlock: { alignItems: "center", gap: 6, marginBottom: 6 },
  logoBadge: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  wordmark: { fontSize: 30, fontWeight: "800", letterSpacing: -0.5 },
  subtitle: { textAlign: "center", fontSize: 14, lineHeight: 20 },
  fieldWrap: { gap: 6 },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  fieldError: { fontSize: 12.5, lineHeight: 17 },
  buttonOuter: { marginTop: 4 },
  button: {
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonBusy: { opacity: 0.75 },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  switchCard: {
    width: "100%",
    maxWidth: 400,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
  },
  switchText: { fontSize: 14 },
  switchLink: { fontWeight: "700" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  footerLink: { fontSize: 12, fontWeight: "600" },
  footerDot: { fontSize: 12 },
});
