import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import type { GenerateMetadataFunction, Metadata } from "expo-router/server";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getBaseUrl } from "../../lib/auth-client";
import type { PublicLinkInfo } from "../../lib/api";
import {
  AliasAvatar,
  GradientView,
  LoadingView,
  Toast,
  useToast,
} from "../../lib/components";
import { safetyProblem } from "../../lib/safety";
import { copyLinkToClipboard, SITE_ORIGIN } from "../../lib/share";
import { storyGradientPair } from "../../lib/theme";
import { usePalette } from "../../lib/theme-context";

/**
 * PUBLIC page behind a personal confession link (/c/<slug>).
 * Works logged out: anyone with the link can send an anonymous,
 * safety-screened confession. Anonymous senders get a private reply
 * link — the only way back into the thread.
 */

const OG_DESCRIPTION =
  "Anonymous confessions on Crush IG. No names, no contact info — just your words.";

/**
 * Per-slug Open Graph metadata, resolved on the server before the HTML
 * stream begins (Expo Router `generateMetadata`, SDK 58) so a link
 * pasted into WhatsApp/Instagram renders a proper preview card:
 * "Send <alias> an anonymous confession" + the branded OG image.
 * The profile data comes from the same public API the page itself
 * uses; unknown/disabled slugs fall back to generic Crush IG tags.
 * This function is stripped from the client bundle.
 */
export const generateMetadata: GenerateMetadataFunction = async (
  request,
  params,
) => {
  const slug = typeof params.slug === "string" ? params.slug : "";
  const origin = request ? new URL(request.url).origin : SITE_ORIGIN;
  const image = {
    url: `${origin}/og-image.png`,
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Crush IG — anonymous confessions",
  };
  const fallback: Metadata = {
    title: "Crush IG — Anonymous Confessions",
    description: OG_DESCRIPTION,
    openGraph: {
      title: "Crush IG — Anonymous Confessions",
      description: OG_DESCRIPTION,
      siteName: "Crush IG",
      type: "website",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: "Crush IG — Anonymous Confessions",
      description: OG_DESCRIPTION,
      images: [image.url],
    },
  };
  if (!slug) return fallback;
  try {
    const res = await fetch(
      `${origin}/api/c/${encodeURIComponent(slug)}`,
    );
    if (!res.ok) return fallback;
    const info = (await res.json()) as { alias?: string };
    if (!info.alias) return fallback;
    const title = `Send ${info.alias} an anonymous confession`;
    return {
      title: `${title} — Crush IG`,
      description: OG_DESCRIPTION,
      openGraph: {
        title,
        description: OG_DESCRIPTION,
        url: `${origin}/c/${slug}`,
        siteName: "Crush IG",
        type: "website",
        images: [image],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description: OG_DESCRIPTION,
        images: [image.url],
      },
    };
  } catch {
    return fallback;
  }
};

async function fetchLink(slug: string): Promise<PublicLinkInfo> {
  const res = await fetch(`${getBaseUrl()}/api/c/${encodeURIComponent(slug)}`);
  const data = (await res.json().catch(() => ({}))) as PublicLinkInfo & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? "Link not found.");
  return data;
}

export default function PublicConfessionLink() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  // Scroll padding that also clears the status bar / nav bar on
  // edge-to-edge Android (this page has no native header). ~0 on web.
  const scrollPadding = {
    paddingTop: 20 + insets.top,
    paddingBottom: 20 + insets.bottom,
  };
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [body, setBody] = useState("");
  const [website, setWebsite] = useState(""); // honeypot — humans never see it
  const [error, setError] = useState<string | null>(null);
  const [replyToken, setReplyToken] = useState<string | null>(null);
  const [sentAnonymously, setSentAnonymously] = useState(false);
  const { toast, showToast } = useToast();

  const query = useQuery({
    queryKey: ["public-link", slug],
    queryFn: () => fetchLink(slug),
    retry: false,
  });

  const send = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        `${getBaseUrl()}/api/c/${encodeURIComponent(slug)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ body: body.trim(), website }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        replyToken?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Could not send. Try again.");
      return data;
    },
    onSuccess: (data) => {
      setSentAnonymously(true);
      if (data.replyToken) setReplyToken(data.replyToken);
    },
    onError: (e) => setError((e as Error).message),
  });

  function onSend() {
    setError(null);
    const text = body.trim();
    if (text.length < 3) return setError("Write a little more first.");
    const problem = safetyProblem(text);
    if (problem) return setError(problem);
    if (send.isPending) return; // no duplicate submissions
    send.mutate();
  }

  async function onCopyReplyLink() {
    if (!replyToken) return;
    const outcome = await copyLinkToClipboard(
      `${SITE_ORIGIN}/c/reply/${replyToken}`,
    );
    if (outcome.status === "copied") showToast("Reply link copied.");
    else if (outcome.status === "error") showToast(outcome.message);
  }

  if (query.isPending) return <LoadingView label="Opening link…" />;

  if (query.isError || !query.data) {
    return (
      <View style={[styles.center, { backgroundColor: palette.bg }]}>
        <Text style={[styles.notFoundTitle, { color: palette.text }]}>
          This link doesn&apos;t exist
        </Text>
        <Text style={[styles.notFoundText, { color: palette.muted }]}>
          The confession link may have been turned off, or the address is
          wrong. Check the link and try again.
        </Text>
      </View>
    );
  }

  const info = query.data;
  const [from, to] = storyGradientPair(info.gradientKey);

  if (sentAnonymously) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: palette.bg }}
        contentContainerStyle={[styles.scrollContent, scrollPadding]}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.sentTitle, { color: palette.text }]}>
            Sent anonymously 💌
          </Text>
          <Text style={[styles.sentText, { color: palette.muted }]}>
            {info.alias} can read it in their inbox. They don&apos;t know who sent
            it — and they never will from us.
          </Text>
          {replyToken ? (
            <>
              <Text style={[styles.sentText, { color: palette.muted }]}>
                If they reply, this private link is the ONLY way to see it.
                Save it now — it can&apos;t be recovered.
              </Text>
              <View
                style={[
                  styles.linkBox,
                  {
                    backgroundColor: palette.surfaceAlt,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text style={[styles.linkText, { color: palette.text }]}>
                  {SITE_ORIGIN}/c/reply/{replyToken}
                </Text>
              </View>
              <Pressable
                style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                onPress={onCopyReplyLink}
              >
                <Text style={styles.primaryBtnText}>Copy my reply link</Text>
              </Pressable>
            </>
          ) : (
            <Text style={[styles.sentText, { color: palette.muted }]}>
              You&apos;re logged in, so any reply will appear in your Activity.
            </Text>
          )}
        </View>
        <Toast toast={toast} />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={[styles.scrollContent, scrollPadding]}
      keyboardShouldPersistTaps="handled"
    >
      <GradientView colors={[from, to]} style={styles.header}>
        <AliasAvatar alias={info.alias} imageUrl={info.avatarUrl} size={72} />
        <Text style={styles.headerAlias}>{info.alias}</Text>
        {info.bio ? <Text style={styles.headerBio}>{info.bio}</Text> : null}
        <Text style={styles.headerPrompt}>
          Send {info.alias} an anonymous confession
        </Text>
      </GradientView>

      <View
        style={[
          styles.card,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: palette.surfaceAlt,
              borderColor: palette.border,
              color: palette.text,
            },
          ]}
          placeholder="Say it from the heart…"
          placeholderTextColor={palette.muted}
          value={body}
          onChangeText={setBody}
          maxLength={500}
          multiline
          autoFocus
        />
        {/* Honeypot: hidden from humans, bots fill it and are silently dropped. */}
        <TextInput
          style={styles.honeypot}
          value={website}
          onChangeText={setWebsite}
          autoComplete="off"
          importantForAutofill="no"
        />
        <Text style={[styles.counter, { color: palette.muted }]}>
          {body.length}/500
        </Text>
        {error && (
          <Text style={[styles.error, { color: palette.error }]}>{error}</Text>
        )}
        <Pressable
          style={[
            styles.primaryBtn,
            { backgroundColor: palette.primary },
            (send.isPending || body.trim().length < 3) && styles.disabled,
          ]}
          onPress={onSend}
          disabled={send.isPending || body.trim().length < 3}
        >
          <Text style={styles.primaryBtnText}>
            {send.isPending ? "Sending…" : "Send anonymously"}
          </Text>
        </Pressable>
        <Text style={[styles.safetyNote, { color: palette.muted }]}>
          Fully anonymous — no account needed. Messages are screened: no
          phone numbers, emails, addresses or social handles allowed.
        </Text>
      </View>
      <Toast toast={toast} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, alignItems: "center", padding: 20, gap: 14 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    gap: 8,
  },
  notFoundTitle: { fontSize: 20, fontWeight: "800", textAlign: "center" },
  notFoundText: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  header: {
    width: "100%",
    maxWidth: 440,
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
    gap: 6,
  },
  headerAlias: { color: "#fff", fontSize: 20, fontWeight: "800" },
  headerBio: { color: "#fff", opacity: 0.9, fontSize: 13, textAlign: "center" },
  headerPrompt: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "600",
    marginTop: 6,
    textAlign: "center",
  },
  card: {
    width: "100%",
    maxWidth: 440,
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    gap: 10,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    minHeight: 110,
    textAlignVertical: "top",
  },
  honeypot: { height: 0, opacity: 0, position: "absolute" },
  counter: { fontSize: 11, textAlign: "right" },
  error: { fontSize: 13, lineHeight: 18 },
  primaryBtn: {
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
  },
  primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  disabled: { opacity: 0.5 },
  safetyNote: { fontSize: 12, lineHeight: 17, textAlign: "center" },
  sentTitle: { fontSize: 19, fontWeight: "800" },
  sentText: { fontSize: 14, lineHeight: 20 },
  linkBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  linkText: { fontSize: 12.5 },
});
