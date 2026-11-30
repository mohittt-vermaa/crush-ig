import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  apiFetch,
  type ConversationSummary,
  type DmMessageView,
} from "../../../lib/api";
import { EmptyView, ErrorView, LoadingView } from "../../../lib/components";
import { safetyProblem } from "../../../lib/safety";
import { theme } from "../../../lib/theme";

interface ConversationData {
  conversation: ConversationSummary;
  messages: DmMessageView[];
}

/**
 * A direct-message conversation (1:1 or group). Modelled on the claim
 * chat, with the message-request states on top:
 * - I'm the pending recipient → Accept / Decline banner, no composer.
 * - I'm the requester, still pending → composer with a 3-message cap
 *   (the API enforces it too).
 * - Group → a Leave button; leaving removes my membership.
 */
export default function DmChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["conversation", id],
    queryFn: () =>
      apiFetch<ConversationData>(`/api/conversations/${id}`),
    refetchInterval: 5000,
  });

  const markRead = useMutation({
    mutationFn: () =>
      apiFetch(`/api/conversations/${id}/read`, { method: "POST" }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["conversations"] }),
  });

  const messageCount = query.data?.messages.length ?? 0;
  useEffect(() => {
    if (messageCount > 0) markRead.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageCount, id]);

  const send = useMutation({
    mutationFn: () =>
      apiFetch(`/api/conversations/${id}`, {
        method: "POST",
        body: JSON.stringify({ text: draft }),
      }),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: ["conversation", id] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
    onError: (e) => setError((e as Error).message),
  });

  const accept = useMutation({
    mutationFn: () =>
      apiFetch(`/api/conversations/${id}/accept`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["conversation", id] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
    onError: (e) => setError((e as Error).message),
  });
  const decline = useMutation({
    mutationFn: () =>
      apiFetch(`/api/conversations/${id}/decline`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      router.back();
    },
    onError: (e) => setError((e as Error).message),
  });
  const leave = useMutation({
    mutationFn: () =>
      apiFetch(`/api/conversations/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      router.back();
    },
    onError: (e) => setError((e as Error).message),
  });

  function onSend() {
    setError(null);
    if (draft.trim().length < 1) return;
    const problem = safetyProblem(draft);
    if (problem) return setError(problem);
    if (send.isPending) return;
    send.mutate();
  }

  const conv = query.data?.conversation;
  const iAmPendingRecipient = conv?.myStatus === "request_pending";
  const otherPending =
    conv && !conv.isGroup
      ? conv.members.some((m) => !m.isMe && m.status === "request_pending")
      : false;
  const mySentCount =
    query.data?.messages.filter((m) => m.isMine).length ?? 0;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: conv?.title ?? "Messages" }} />
      {query.isPending ? (
        <LoadingView label="Loading conversation…" />
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : (
        <>
          {conv?.isGroup && (
            <View style={styles.groupBar}>
              <Text style={styles.groupBarText} numberOfLines={1}>
                {conv.members.map((m) => m.alias.split(" #")[0]).join(", ")}
              </Text>
              <Pressable
                onPress={() => leave.mutate()}
                disabled={leave.isPending}
                hitSlop={8}
              >
                <Text style={styles.leaveText}>
                  {leave.isPending ? "Leaving…" : "Leave group"}
                </Text>
              </Pressable>
            </View>
          )}

          {query.data.messages.length === 0 ? (
            <EmptyView message="No messages yet. Say hi — everyone here is anonymous, and contact details/locations are blocked to keep it safe." />
          ) : (
            <FlatList
              data={query.data.messages}
              keyExtractor={(m) => m.id}
              contentContainerStyle={{ padding: 16, gap: 8 }}
              renderItem={({ item }) => (
                <View
                  style={[
                    styles.bubble,
                    item.isMine ? styles.bubbleMine : styles.bubbleTheirs,
                  ]}
                >
                  {!item.isMine && (
                    <Text style={styles.sender}>{item.senderAlias}</Text>
                  )}
                  <Text style={item.isMine ? styles.bodyMine : styles.body}>
                    {item.text}
                  </Text>
                </View>
              )}
            />
          )}

          {iAmPendingRecipient ? (
            <View style={styles.requestBanner}>
              <Text style={styles.requestText}>
                They&apos;d like to chat. Accept to reply — declining hides
                this from both of you.
              </Text>
              {error && <Text style={styles.error}>{error}</Text>}
              <View style={styles.requestBtns}>
                <Pressable
                  style={[
                    styles.acceptBtn,
                    (accept.isPending || decline.isPending) && styles.disabled,
                  ]}
                  disabled={accept.isPending || decline.isPending}
                  onPress={() => accept.mutate()}
                >
                  <Text style={styles.acceptText}>Accept</Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.declineBtn,
                    (accept.isPending || decline.isPending) && styles.disabled,
                  ]}
                  disabled={accept.isPending || decline.isPending}
                  onPress={() => decline.mutate()}
                >
                  <Text style={styles.declineText}>Decline</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              {otherPending && (
                <Text style={styles.pendingHint}>
                  Request sent — you can send up to 3 messages until they
                  accept ({mySentCount}/3 sent).
                </Text>
              )}
              {error && <Text style={styles.error}>{error}</Text>}
              <View
                style={[
                  styles.composer,
                  { paddingBottom: Math.max(12, insets.bottom + 4) },
                ]}
              >
                <TextInput
                  style={styles.input}
                  placeholder="Message anonymously…"
                  placeholderTextColor={theme.muted}
                  value={draft}
                  onChangeText={setDraft}
                  multiline
                  maxLength={1000}
                />
                <Pressable
                  style={[
                    styles.sendBtn,
                    (send.isPending || draft.trim().length < 1) &&
                      styles.disabled,
                  ]}
                  onPress={onSend}
                  disabled={send.isPending || draft.trim().length < 1}
                >
                  <Text style={styles.sendText}>
                    {send.isPending ? "Sending…" : "Send"}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  groupBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomColor: theme.border,
    borderBottomWidth: 1,
    backgroundColor: theme.card,
  },
  groupBarText: { color: theme.muted, fontSize: 12.5, flex: 1 },
  leaveText: { color: theme.error, fontWeight: "700", fontSize: 12.5 },
  bubble: {
    maxWidth: "82%",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleMine: { alignSelf: "flex-end", backgroundColor: theme.primary },
  bubbleTheirs: {
    alignSelf: "flex-start",
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
  },
  sender: { fontSize: 11, color: theme.muted, marginBottom: 2 },
  body: { color: theme.text, fontSize: 15, lineHeight: 21 },
  bodyMine: { color: "#fff", fontSize: 15, lineHeight: 21 },
  pendingHint: {
    color: theme.muted,
    fontSize: 12.5,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  error: { color: theme.error, paddingHorizontal: 16, paddingTop: 6 },
  composer: {
    flexDirection: "row",
    gap: 8,
    padding: 12,
    borderTopColor: theme.border,
    borderTopWidth: 1,
    backgroundColor: theme.card,
    alignItems: "flex-end",
  },
  input: {
    flex: 1,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.text,
    maxHeight: 110,
  },
  sendBtn: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  disabled: { opacity: 0.6 },
  sendText: { color: "#fff", fontWeight: "700" },
  requestBanner: {
    borderTopColor: theme.border,
    borderTopWidth: 1,
    backgroundColor: theme.card,
    padding: 16,
    gap: 10,
  },
  requestText: { color: theme.text, fontSize: 13.5, lineHeight: 19 },
  requestBtns: { flexDirection: "row", gap: 8 },
  acceptBtn: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  acceptText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  declineBtn: {
    borderColor: theme.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  declineText: { color: theme.primaryDark, fontWeight: "700", fontSize: 13 },
});
