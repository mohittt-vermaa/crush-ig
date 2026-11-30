import { router } from "expo-router";
import type { GenerateMetadataFunction } from "expo-router/server";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { genericSiteMetadata } from "../lib/site-metadata";
import { usePalette } from "../lib/theme-context";

/** Server-only <title>/description for the web build. */
export const generateMetadata: GenerateMetadataFunction = async (request) => ({
  ...genericSiteMetadata(request),
  title: "Page not found — Crush IG",
});

/**
 * Branded 404 for any unmatched route (web URLs especially). The root
 * index route decides where "Home" actually is — tabs when signed in,
 * sign-in when not — so the button just goes there.
 */
export default function NotFound() {
  const palette = usePalette();
  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <Text style={[styles.wordmark, { color: palette.text }]}>
        Crush <Text style={{ color: palette.primary }}>IG</Text>
      </Text>
      <Text style={[styles.title, { color: palette.text }]}>
        This page doesn&apos;t exist
      </Text>
      <Text style={[styles.body, { color: palette.muted }]}>
        The link may be broken, or the page may have been removed.
      </Text>
      <Pressable
        style={[styles.btn, { backgroundColor: palette.primary }]}
        onPress={() => router.replace("/")}
        accessibilityRole="button"
      >
        <Text style={styles.btnText}>Back to Home</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    gap: 10,
  },
  wordmark: { fontSize: 26, fontWeight: "800", letterSpacing: -0.5 },
  title: { fontSize: 20, fontWeight: "800", textAlign: "center" },
  body: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  btn: {
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 24,
    alignItems: "center",
    marginTop: 8,
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
});
