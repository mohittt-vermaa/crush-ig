import type { GenerateMetadataFunction } from "expo-router/server";
import { ScrollView, StyleSheet, Text } from "react-native";
import { genericSiteMetadata } from "../../lib/site-metadata";
import { usePalette } from "../../lib/theme-context";

/** Server-only <title>/description for the web build. */
export const generateMetadata: GenerateMetadataFunction = async (request) => ({
  ...genericSiteMetadata(request),
  title: "Privacy Policy — Crush IG",
});

/**
 * Privacy Policy — plain language, and honest: it describes what the app
 * actually does (aliases only, safety screening, no location/contact data
 * by design, report/block, data in Neon/Vercel).
 */
export default function PrivacyPolicy() {
  const palette = usePalette();
  const h = [styles.h, { color: palette.text }];
  const p = [styles.p, { color: palette.muted }];
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: palette.text }]}>Privacy Policy</Text>
      <Text style={p}>Last updated: 30 November 2026</Text>

      <Text style={h}>What Crush IG is</Text>
      <Text style={p}>
        Crush IG lets people share anonymous confessions and receive them
        through a personal link. Your public identity in the app is a random
        alias (like &quot;Secret Admirer #4821&quot;) — never your name or email.
      </Text>

      <Text style={h}>What we store</Text>
      <Text style={p}>
        • Your account email and a securely hashed password (we never store
        your password in plain text, and we never display your email to
        anyone).{"\n"}
        • Your alias, optional bio, and your personal-link settings.{"\n"}
        • The confessions, stories, comments, claims, chats, inbox messages
        and replies you create.{"\n"}
        • Reports and blocks you make, so we can act on them and filter your
        experience.
      </Text>

      <Text style={h}>What we never collect — by design</Text>
      <Text style={p}>
        There is no field anywhere in Crush IG for your location, address,
        phone number, or social-media handles, and our database has no
        columns for them. Every message is screened by an automated safety
        filter that rejects phone numbers, emails, addresses, links and
        social handles before it is stored.
      </Text>

      <Text style={h}>How anonymity works</Text>
      <Text style={p}>
        Confessions sent through a personal link are anonymous. If the
        sender is logged out, we store no identity for them at all — only a
        scrambled hash of a private reply token that the sender keeps. If
        the sender is logged in, we keep their account id privately so your
        blocks can filter them out; it is never shown to you or anyone else.
      </Text>

      <Text style={h}>Who processes the data</Text>
      <Text style={p}>
        The app runs on Vercel (hosting) and Neon (database). Your data is
        stored there so the app can work. We do not sell your data, and we
        do not run third-party advertising trackers.
      </Text>

      <Text style={h}>Your controls</Text>
      <Text style={p}>
        You can turn your personal link off at any time, block or report any
        account, delete individual confessions, and delete your whole
        account from Settings — deleting your account permanently removes
        your profile, posts, chats and inbox.
      </Text>

      <Text style={h}>Contact</Text>
      <Text style={p}>
        Questions or concerns? Use Settings → Feedback inside the app.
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
