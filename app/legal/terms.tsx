import type { GenerateMetadataFunction } from "expo-router/server";
import { ScrollView, StyleSheet, Text } from "react-native";
import { genericSiteMetadata } from "../../lib/site-metadata";
import { usePalette } from "../../lib/theme-context";

/** Server-only <title>/description for the web build. */
export const generateMetadata: GenerateMetadataFunction = async (request) => ({
  ...genericSiteMetadata(request),
  title: "Terms of Use — Crush IG",
});

/** Terms — plain language, matching the app's actual rules and filters. */
export default function Terms() {
  const palette = usePalette();
  const h = [styles.h, { color: palette.text }];
  const p = [styles.p, { color: palette.muted }];
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: palette.text }]}>Terms of Use</Text>
      <Text style={p}>Last updated: 30 November 2026</Text>

      <Text style={h}>The basics</Text>
      <Text style={p}>
        Crush IG is a place to share your own feelings, anonymously, through
        confessions and personal links. By using the app you agree to these
        terms.
      </Text>

      <Text style={h}>Speak only for yourself</Text>
      <Text style={p}>
        Confessions are about YOUR feelings. Describe people vaguely (&quot;the
        person in my morning lecture&quot;) — never post someone else&apos;s name,
        photo, location, or contact details, and never try to find or reveal
        another person&apos;s identity. Claiming a confession means &quot;this might
        be about me&quot; — you can only ever speak for yourself.
      </Text>

      <Text style={h}>Prohibited content</Text>
      <Text style={p}>
        No phone numbers, emails, addresses, links, or social handles (the
        app blocks these automatically). No harassment, threats, hate,
        sexual content involving minors, impersonation, or spam. Automated
        filters screen every message, and reported content may be removed
        and accounts suspended.
      </Text>

      <Text style={h}>Your account</Text>
      <Text style={p}>
        Keep your password private — anyone with it can use your account.
        Your alias is your only public identity; what you choose to reveal
        about yourself in your own words is your responsibility.
      </Text>

      <Text style={h}>Your content</Text>
      <Text style={p}>
        You keep ownership of what you write. You give Crush IG permission
        to store and display it inside the app so the service can work. You
        can delete your content, or your whole account, at any time from
        Settings.
      </Text>

      <Text style={h}>The service</Text>
      <Text style={p}>
        Crush IG is provided &quot;as is&quot;, without guarantees of uptime or
        availability. We may change or discontinue features, and we may
        update these terms — the current version always lives on this page.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 8, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: "800", marginBottom: 2 },
  h: { fontSize: 15.5, fontWeight: "800", marginTop: 14 },
  p: { fontSize: 14, lineHeight: 21 },
});
