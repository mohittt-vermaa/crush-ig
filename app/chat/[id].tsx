import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiFetch, type MessageView } from "../../lib/api";
import { EmptyView, ErrorView, LoadingView } from "../../lib/components";
import { safetyProblem } from "../../lib/safety";
import { theme } from "../../lib/theme";

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["messages", id],
    queryFn: () =>
      apiFetch<{ messages: MessageView[] }>(`/api/claims/${id}/messages`),
    refetchInterval: 5000,
  });

  const send = useMutation({
    mutationFn: () =>
      apiFetch(`/api/claims/${id}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: draft }),
      }),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: ["messages", id] });
      queryClient.invalidateQueries({ queryKey: ["my"] });
    },
    onError: (e) => setError((e as Error).message),
  });

  function onSend() {
    setError(null);
    if (draft.trim().length < 1) return;
    const problem = safetyProblem(draft);
    if (problem) return setError(problem);
    if (send.isPending) return; // no duplicate sends
    send.mutate();
  }

  return (
    <View style={styles.screen}>
      {query.isPending ? (
        <LoadingView label="Loading chat…" />
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : query.data.messages.length === 0 ? (
        <EmptyView message="No messages yet. Say hi — you're both anonymous here, and contact details/locations are blocked to keep it safe." />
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
                {item.body}
              </Text>
            </View>
          )}
        />
      )}
      {error && <Text style={styles.error}>{error}</Text>}
      <View
        style={[
          styles.composer,
          // Keep the composer (and its Send button) above the Android
          // navigation bar on edge-to-edge; ~0 inset on web.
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
            (send.isPending || draft.trim().length < 1) && styles.disabled,
          ]}
          onPress={onSend}
          disabled={send.isPending || draft.trim().length < 1}
        >
          <Text style={styles.sendText}>
            {send.isPending ? "Sending…" : "Send"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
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
});
