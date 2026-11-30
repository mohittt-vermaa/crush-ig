import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { getBaseUrl } from "../../../lib/auth-client";
import type { InboxReply } from "../../../lib/api";
import { ErrorView, LoadingView, timeAgo } from "../../../lib/components";
import { safetyProblem } from "../../../lib/safety";
import { usePalette } from "../../../lib/theme-context";

/**
 * The anonymous sender's private thread (/c/reply/<token>).
 * The token in the URL is the only credential — whoever holds it is the
 * sender, as far as anyone can ever know.
 */

interface ThreadData {
  alias: string;
  body: string;
  reaction: string | null;
  createdAt: string;
  replies: InboxReply[];
}

async function fetchThread(token: string): Promise<ThreadData> {
  const res = await fetch(
    `${getBaseUrl()}/api/c/reply/${encodeURIComponent(token)}`,
  );
  const data = (await res.json().catch(() => ({}))) as ThreadData & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? "Thread not found.");
  return data;
}

export default function ReplyThread() {
  const palette = usePalette();
  const { token } = useLocalSearchParams<{ token: string }>();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["reply-thread", token],
    queryFn: () => fetchThread(token),
    retry: false,
  });

  const send = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        `${getBaseUrl()}/api/c/reply/${encodeURIComponent(token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: draft.trim() }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Could not send. Try again.");
      return data;
    },
    onSuccess: () => {
      setDraft("");
      setError(null);
      queryClient.invalidateQueries({ queryKey: ["reply-thread", token] });
    },
    onError: (e) => setError((e as Error).message),
  });

  function onSend() {
    const text = draft.trim();
    if (!text) return;
    const problem = safetyProblem(text);
    if (problem) return setError(problem);
    if (send.isPending) return;
    send.mutate();
  }

  if (query.isPending) return <LoadingView label="Opening your thread…" />;
  if (query.isError || !query.data) {
    return (
      <ErrorView
        message="This reply link doesn't exist. It may have been mistyped, or the confession was deleted."
        onRetry={() => query.refetch()}
      />
    );
  }

  const thread = query.data;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.intro, { color: palette.muted }]}>
        Your anonymous confession to {thread.alias} — only someone with this
        link can see this thread.
      </Text>

      <View
        style={[
          styles.confessionCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.confessionBody, { color: palette.text }]}>
          “{thread.body}”
        </Text>
        <Text style={[styles.meta, { color: palette.muted }]}>
          You · {timeAgo(thread.createdAt)}
          {thread.reaction ? ` · They reacted ${thread.reaction}` : ""}
        </Text>
      </View>

      {thread.replies.map((r, i) => (
        <View
          key={i}
          style={[
            styles.replyRow,
            r.authorRole === "sender"
              ? [
                  styles.replyMine,
                  { backgroundColor: palette.surfaceAlt },
                ]
              : [
                  styles.replyTheirs,
                  {
                    backgroundColor: palette.card,
                    borderColor: palette.border,
                  },
                ],
          ]}
        >
          <Text style={[styles.replyBody, { color: palette.text }]}>
            {r.body}
          </Text>
          <Text style={[styles.meta, { color: palette.muted }]}>
            {r.authorRole === "sender" ? "You" : thread.alias} ·{" "}
            {timeAgo(r.createdAt)}
          </Text>
        </View>
      ))}

      <View
        style={[
          styles.replyBox,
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
          placeholder="Write a reply…"
          placeholderTextColor={palette.muted}
          value={draft}
          onChangeText={setDraft}
          maxLength={500}
          multiline
        />
        {error && (
          <Text style={[styles.error, { color: palette.error }]}>{error}</Text>
        )}
        <Pressable
          style={[
            styles.sendBtn,
            { backgroundColor: palette.primary },
            (send.isPending || !draft.trim()) && styles.disabled,
          ]}
          onPress={onSend}
          disabled={send.isPending || !draft.trim()}
        >
          <Text style={styles.sendBtnText}>
            {send.isPending ? "Sending…" : "Reply anonymously"}
          </Text>
        </Pressable>
        <Text style={[styles.safetyNote, { color: palette.muted }]}>
          Still fully anonymous. Messages are screened: no phone numbers,
          emails, addresses or social handles.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10, paddingBottom: 32 },
  intro: { fontSize: 13, lineHeight: 18 },
  confessionCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  confessionBody: { fontSize: 16, lineHeight: 23 },
  meta: { fontSize: 11.5 },
  replyRow: {
    borderRadius: 14,
    padding: 12,
    gap: 4,
    maxWidth: "88%",
  },
  replyMine: { alignSelf: "flex-end" },
  replyTheirs: { alignSelf: "flex-start", borderWidth: 1 },
  replyBody: { fontSize: 14.5, lineHeight: 20 },
  replyBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    marginTop: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    minHeight: 52,
    textAlignVertical: "top",
  },
  error: { fontSize: 13 },
  sendBtn: { borderRadius: 999, paddingVertical: 11, alignItems: "center" },
  sendBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  disabled: { opacity: 0.5 },
  safetyNote: { fontSize: 12, lineHeight: 16, textAlign: "center" },
});
