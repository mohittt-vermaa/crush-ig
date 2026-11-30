import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  apiFetch,
  type ConversationRequest,
  type ConversationSummary,
} from "../../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  LoadingView,
  timeAgo,
  Toast,
  useToast,
} from "../../lib/components";
import { theme } from "../../lib/theme";

interface ConversationsData {
  conversations: ConversationSummary[];
  requests: ConversationRequest[];
}

/**
 * Message requests — 1:1 conversations where someone reached out to me
 * first. I can read their (max 3) messages, then accept (the chat opens
 * fully) or decline (hidden from both; they can't re-ask for 7 days).
 */
export default function Requests() {
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();

  const query = useQuery({
    queryKey: ["conversations"],
    queryFn: () => apiFetch<ConversationsData>("/api/conversations"),
  });

  const accept = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/conversations/${id}/accept`, { method: "POST" }),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      router.replace(`/chat/dm/${id}`);
    },
    onError: (e) => showToast((e as Error).message),
  });
  const decline = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/conversations/${id}/decline`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      showToast("Request declined.");
    },
    onError: (e) => showToast((e as Error).message),
  });

  if (query.isPending) return <LoadingView label="Loading requests…" />;
  if (query.isError)
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );

  const requests = query.data.requests;
  const busy = accept.isPending || decline.isPending;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Text style={styles.hint}>
          People who message you first land here. Accept to chat freely,
          or decline — they won&apos;t be told, and they can&apos;t ask
          again for 7 days.
        </Text>
        {requests.length === 0 ? (
          <EmptyState
            glyph="chat"
            title="No requests right now"
            body="When someone sends you a first message, it shows up here for you to accept or decline."
            actionLabel="Back to chats"
            onAction={() => router.back()}
          />
        ) : (
          requests.map((r) => {
            const other = r.members.find((m) => !m.isMe);
            return (
              <View key={r.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <AliasAvatar
                    alias={other?.alias ?? "?"}
                    imageUrl={other?.avatarUrl}
                    size={44}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.alias}>{other?.alias ?? "Someone"}</Text>
                    <Text style={styles.time}>
                      {r.lastMessage
                        ? timeAgo(r.lastMessage.createdAt)
                        : "Just now"}
                    </Text>
                  </View>
                </View>
                {r.messages.map((m) => (
                  <View key={m.id} style={styles.bubble}>
                    <Text style={styles.bubbleText}>{m.text}</Text>
                  </View>
                ))}
                <View style={styles.btnRow}>
                  <Pressable
                    style={[styles.acceptBtn, busy && styles.disabled]}
                    disabled={busy}
                    onPress={() => accept.mutate(r.id)}
                  >
                    <Text style={styles.acceptText}>Accept & chat</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.declineBtn, busy && styles.disabled]}
                    disabled={busy}
                    onPress={() => decline.mutate(r.id)}
                  >
                    <Text style={styles.declineText}>Decline</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  hint: {
    color: theme.muted,
    fontSize: 13,
    lineHeight: 19,
    marginHorizontal: 16,
    marginTop: 14,
  },
  card: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginHorizontal: 16,
    marginTop: 12,
    gap: 10,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  alias: { fontSize: 15, fontWeight: "700", color: theme.text },
  time: { fontSize: 12, color: theme.muted },
  bubble: {
    alignSelf: "flex-start",
    maxWidth: "88%",
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleText: { color: theme.text, fontSize: 14, lineHeight: 20 },
  btnRow: { flexDirection: "row", gap: 8 },
  acceptBtn: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  acceptText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  declineBtn: {
    borderColor: theme.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  declineText: { color: theme.primaryDark, fontWeight: "700", fontSize: 13 },
  disabled: { opacity: 0.5 },
});
