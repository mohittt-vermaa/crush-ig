import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { apiFetch, type MyData } from "../../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  RowSkeleton,
  timeAgo,
} from "../../lib/components";
import { theme } from "../../lib/theme";

export default function Chats() {
  const query = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });

  if (query.isPending)
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Chats</Text>
        {[0, 1, 2, 3, 4].map((i) => (
          <RowSkeleton key={i} />
        ))}
      </View>
    );
  if (query.isError)
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Chats</Text>
      {query.data.chats.length === 0 ? (
        <EmptyState
          glyph="chat"
          title="No chats yet"
          body="When a claim is accepted — yours or one on your post — the anonymous chat appears here."
          actionLabel="See confessions"
          onAction={() => router.push("/(tabs)")}
        />
      ) : (
        <FlatList
          data={query.data.chats}
          keyExtractor={(c) => c.claimId}
          contentContainerStyle={{ paddingBottom: 24 }}
          refreshing={query.isRefetching}
          onRefresh={() => query.refetch()}
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() => router.push(`/chat/${item.claimId}`)}
            >
              <AliasAvatar alias={item.otherAlias} imageUrl={item.otherAvatarUrl} size={48} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTop}>
                  <Text style={styles.alias}>{item.otherAlias}</Text>
                  {item.lastMessageAt && (
                    <Text style={styles.time}>
                      {timeAgo(item.lastMessageAt)}
                    </Text>
                  )}
                </View>
                <Text style={styles.label}>re: {item.targetLabel}</Text>
                <Text style={styles.last} numberOfLines={1}>
                  {item.lastMessage ?? "Say hi — you're both anonymous here."}
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: theme.text,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  alias: { fontSize: 15, fontWeight: "700", color: theme.text },
  time: { fontSize: 12, color: theme.muted },
  label: { fontSize: 13, color: theme.primaryDark },
  last: { fontSize: 13, color: theme.muted },
});
