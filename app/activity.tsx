import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { apiFetch, type ActivityItem } from "../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  Glyph,
  RowSkeleton,
  timeAgo,
} from "../lib/components";
import { theme } from "../lib/theme";

const TYPE_ICONS: Record<ActivityItem["type"], { glyph: string; color: string }> = {
  heart: { glyph: "heart", color: theme.primary },
  claim: { glyph: "spark", color: "#F59E0B" },
  claim_result: { glyph: "check", color: "#34D399" },
  message: { glyph: "chats", color: "#60A5FA" },
  inbox: { glyph: "comment", color: "#A78BFA" },
  inbox_reply: { glyph: "chat", color: "#F472B6" },
};

export default function Activity() {
  const query = useQuery({
    queryKey: ["activity"],
    queryFn: () => apiFetch<{ items: ActivityItem[] }>("/api/activity"),
  });

  if (query.isPending)
    return (
      <View style={styles.screen}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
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

  function onItemPress(item: ActivityItem) {
    if ((item.type === "inbox" || item.type === "inbox_reply") && item.inboxId) {
      router.push(`/inbox/${item.inboxId}`);
    } else if (item.type === "message" && item.claimId) {
      router.push(`/chat/${item.claimId}`);
    } else if (item.type === "claim_result" && item.claimId && item.summary.includes("accepted")) {
      router.push(`/chat/${item.claimId}`);
    } else if (item.postId) {
      router.push(`/post/${item.postId}`);
    }
  }

  return (
    <FlatList
      style={styles.screen}
      data={query.data.items}
      keyExtractor={(i) => i.id}
      refreshing={query.isRefetching}
      onRefresh={() => query.refetch()}
      ListEmptyComponent={
        <EmptyState
          glyph="heart"
          title="Nothing yet"
          body="Hearts, claims and messages about your confessions will show up here."
          actionLabel="Share your link"
          onAction={() => router.push("/(tabs)/profile")}
        />
      }
      renderItem={({ item }) => {
        const icon = TYPE_ICONS[item.type];
        return (
          <Pressable style={styles.row} onPress={() => onItemPress(item)}>
            <View style={styles.avatarWrap}>
              <AliasAvatar alias={item.alias} imageUrl={item.avatarUrl} size={44} />
              <View
                style={[styles.iconBadge, { backgroundColor: icon.color }]}
              >
                <Glyph name={item.type === "heart" ? "heart" : icon.glyph} size={10} color="#fff" filled />
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.summary}>{item.summary}</Text>
              <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
            </View>
          </Pressable>
        );
      }}
      contentContainerStyle={{ paddingVertical: 8 }}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  avatarWrap: { position: "relative" },
  iconBadge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 19,
    height: 19,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    borderColor: theme.bg,
    borderWidth: 2,
  },
  summary: { color: theme.text, fontSize: 14, lineHeight: 19 },
  time: { color: theme.muted, fontSize: 12, marginTop: 2 },
});
