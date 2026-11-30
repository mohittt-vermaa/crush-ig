import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  apiFetch,
  INBOX_REACTIONS,
  type InboxConfession,
  type InboxReply,
} from "../../lib/api";
import {
  ConfirmDeleteModal,
  ErrorView,
  Glyph,
  LoadingView,
  timeAgo,
  Toast,
  useToast,
} from "../../lib/components";
import { safetyProblem } from "../../lib/safety";
import { usePalette } from "../../lib/theme-context";

/**
 * One inbox confession: opens with a subtle scale/fade, marks itself read,
 * and offers reaction, favorite, a reply thread, and delete (with a real
 * confirmation modal — Alert is a no-op on web).
 */

interface ThreadResponse {
  confession: Omit<InboxConfession, "replyCount">;
  replies: InboxReply[];
}

export default function InboxDetail() {
  const palette = usePalette();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { toast, showToast } = useToast();

  // Subtle open animation.
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 260,
      useNativeDriver: true,
    }).start();
  }, [anim]);

  const query = useQuery({
    queryKey: ["inbox", id],
    queryFn: () => apiFetch<ThreadResponse>(`/api/inbox/${id}/reply`),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inbox"] });
    queryClient.invalidateQueries({ queryKey: ["inbox", id] });
  };

  const patch = useMutation({
    mutationFn: (body: {
      isRead?: boolean;
      isFavorite?: boolean;
      reaction?: string | null;
    }) =>
      apiFetch(`/api/inbox/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: invalidate,
    onError: (e) => showToast((e as Error).message),
  });

  // Mark read on open (once the confession has loaded unread).
  const markedRef = useRef(false);
  useEffect(() => {
    if (query.data && !query.data.confession.isRead && !markedRef.current) {
      markedRef.current = true;
      patch.mutate({ isRead: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);

  const reply = useMutation({
    mutationFn: () =>
      apiFetch(`/api/inbox/${id}/reply`, {
        method: "POST",
        body: JSON.stringify({ body: draft.trim() }),
      }),
    onSuccess: () => {
      setDraft("");
      setError(null);
      invalidate();
    },
    onError: (e) => setError((e as Error).message),
  });

  const remove = useMutation({
    mutationFn: () => apiFetch(`/api/inbox/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      router.back();
    },
    onError: (e) => showToast((e as Error).message),
  });

  function onReply() {
    const text = draft.trim();
    if (!text) return;
    const problem = safetyProblem(text);
    if (problem) return setError(problem);
    if (reply.isPending) return;
    reply.mutate();
  }

  if (query.isPending) return <LoadingView label="Opening confession…" />;
  if (query.isError || !query.data) {
    return (
      <ErrorView
        message={
          query.error
            ? (query.error as Error).message
            : "That confession no longer exists."
        }
        onRetry={() => query.refetch()}
      />
    );
  }

  const { confession, replies } = query.data;

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Animated.View
          style={{
            opacity: anim,
            transform: [
              {
                scale: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.96, 1],
                }),
              },
            ],
          }}
        >
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.body, { color: palette.text }]}>
              “{confession.body}”
            </Text>
            <Text style={[styles.meta, { color: palette.muted }]}>
              Anonymous · {timeAgo(confession.createdAt)}
            </Text>

            {/* Reaction picker */}
            <View style={styles.reactionRow}>
              {INBOX_REACTIONS.map((r) => {
                const active = confession.reaction === r;
                return (
                  <Pressable
                    key={r}
                    onPress={() =>
                      patch.mutate({ reaction: active ? null : r })
                    }
                    style={[
                      styles.reactionBtn,
                      {
                        backgroundColor: active
                          ? palette.primary
                          : palette.surfaceAlt,
                        borderColor: active
                          ? palette.primary
                          : palette.border,
                      },
                    ]}
                  >
                    <Text style={styles.reactionEmoji}>{r}</Text>
                  </Pressable>
                );
              })}
              <View style={styles.spacer} />
              <Pressable
                onPress={() =>
                  patch.mutate({ isFavorite: !confession.isFavorite })
                }
                style={[
                  styles.reactionBtn,
                  {
                    backgroundColor: palette.surfaceAlt,
                    borderColor: palette.border,
                  },
                ]}
                accessibilityLabel="Toggle favorite"
              >
                <Glyph
                  name="star"
                  size={17}
                  color={confession.isFavorite ? "#F59E0B" : palette.muted}
                  filled={confession.isFavorite}
                />
              </Pressable>
            </View>
          </View>
        </Animated.View>

        {/* Thread */}
        {replies.map((r) => (
          <View
            key={r.id ?? `${r.createdAt}-${r.body.slice(0, 8)}`}
            style={[
              styles.replyRow,
              r.authorRole === "owner"
                ? [styles.replyMine, { backgroundColor: palette.surfaceAlt }]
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
              {r.authorRole === "owner" ? "You" : "Anonymous sender"} ·{" "}
              {timeAgo(r.createdAt)}
            </Text>
          </View>
        ))}

        {/* Reply box */}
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
            placeholder="Reply to this confession…"
            placeholderTextColor={palette.muted}
            value={draft}
            onChangeText={setDraft}
            maxLength={500}
            multiline
          />
          {error && (
            <Text style={[styles.error, { color: palette.error }]}>
              {error}
            </Text>
          )}
          <Pressable
            style={[
              styles.sendBtn,
              { backgroundColor: palette.primary },
              (reply.isPending || !draft.trim()) && styles.disabled,
            ]}
            onPress={onReply}
            disabled={reply.isPending || !draft.trim()}
          >
            <Text style={styles.sendBtnText}>
              {reply.isPending ? "Sending…" : "Send reply"}
            </Text>
          </Pressable>
          <Text style={[styles.safetyNote, { color: palette.muted }]}>
            The sender stays anonymous; if they kept their reply link they&apos;ll
            see your reply there. Messages are screened like everything else.
          </Text>
        </View>

        <Pressable
          style={[styles.deleteBtn, { borderColor: palette.error }]}
          onPress={() => setConfirmDelete(true)}
        >
          <Text style={[styles.deleteText, { color: palette.error }]}>
            Delete this confession
          </Text>
        </Pressable>
      </ScrollView>

      {/* Delete confirmation (shared Modal — Alert.alert is a no-op on web) */}
      <ConfirmDeleteModal
        visible={confirmDelete}
        title="Delete this confession?"
        message="The confession and its replies will be permanently removed. This can't be undone."
        cancelLabel="Keep it"
        pending={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
      />
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 10, paddingBottom: 36 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  body: { fontSize: 16.5, lineHeight: 24 },
  meta: { fontSize: 11.5 },
  reactionRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  reactionBtn: {
    borderWidth: 1,
    borderRadius: 999,
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  reactionEmoji: { fontSize: 19 },
  spacer: { flex: 1 },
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
    marginTop: 4,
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
  deleteBtn: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 8,
  },
  deleteText: { fontWeight: "700", fontSize: 14 },
});
