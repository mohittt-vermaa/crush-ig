import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  apiFetch,
  type CloseFriendCandidate,
} from "../../lib/api";
import {
  AliasAvatar,
  ErrorView,
  LoadingView,
  Toast,
  useToast,
} from "../../lib/components";
import { theme } from "../../lib/theme";

interface CloseFriendsData {
  friends: CloseFriendCandidate[];
  candidates: CloseFriendCandidate[];
}

/**
 * Close Friends management — people who follow me or whom I follow,
 * each with an Add/Remove toggle. Close-friends stories are only ever
 * shown to the people on this list (and me).
 */
export default function CloseFriendsSettings() {
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();

  const query = useQuery({
    queryKey: ["close-friends"],
    queryFn: () => apiFetch<CloseFriendsData>("/api/close-friends"),
  });

  const toggle = useMutation({
    mutationFn: (c: CloseFriendCandidate) =>
      apiFetch("/api/close-friends", {
        method: c.isCloseFriend ? "DELETE" : "PUT",
        body: JSON.stringify({ alias: c.alias }),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["close-friends"] }),
    onError: (e) => showToast((e as Error).message),
  });

  if (query.isPending) return <LoadingView label="Loading close friends…" />;
  if (query.isError)
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );

  const candidates = query.data.candidates;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 32 }}>
        <Text style={styles.hint}>
          Stories you post to Close friends are only shown to these
          people — nobody else can see them, and they get a green ring.
        </Text>
        {candidates.length === 0 ? (
          <Text style={styles.empty}>
            No one to add yet — close friends are picked from people who
            follow you or whom you follow.
          </Text>
        ) : (
          candidates.map((c) => (
            <View key={c.alias} style={styles.row}>
              <AliasAvatar alias={c.alias} imageUrl={c.avatarUrl} size={44} />
              <Text style={styles.alias}>{c.alias}</Text>
              <Pressable
                style={[
                  styles.toggleBtn,
                  c.isCloseFriend && styles.toggleBtnOn,
                  toggle.isPending && styles.disabled,
                ]}
                disabled={toggle.isPending}
                onPress={() => toggle.mutate(c)}
              >
                <Text
                  style={[
                    styles.toggleText,
                    c.isCloseFriend && styles.toggleTextOn,
                  ]}
                >
                  {c.isCloseFriend ? "Added ✓" : "Add"}
                </Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  hint: { color: theme.muted, fontSize: 13, lineHeight: 19, marginBottom: 6 },
  empty: { color: theme.muted, fontSize: 13.5, lineHeight: 20, marginTop: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  alias: { flex: 1, fontSize: 14.5, fontWeight: "700", color: theme.text },
  toggleBtn: {
    borderColor: theme.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  toggleBtnOn: { backgroundColor: "#16A34A", borderColor: "#16A34A" },
  toggleText: { color: theme.primaryDark, fontWeight: "700", fontSize: 13 },
  toggleTextOn: { color: "#fff" },
  disabled: { opacity: 0.5 },
});
