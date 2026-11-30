import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  apiFetch,
  type InboxConfession,
  type MyData,
} from "../lib/api";
import {
  EmptyState,
  ErrorView,
  Glyph,
  Skeleton,
  Toast,
  timeAgo,
  useToast,
} from "../lib/components";
import { copyLinkToClipboard, SITE_ORIGIN } from "../lib/share";
import { usePalette } from "../lib/theme-context";

type Filter = "all" | "unread" | "favorites";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "favorites", label: "Favorites" },
];

/**
 * Inbox: confessions people sent to my personal link.
 * Unread are bold with a dot; favorites carry a star; reactions show as a
 * chip. Tapping opens the thread (which also marks it read).
 */
export default function Inbox() {
  const palette = usePalette();
  const [filter, setFilter] = useState<Filter>("all");
  const { toast, showToast } = useToast();

  const query = useQuery({
    queryKey: ["inbox"],
    queryFn: () =>
      apiFetch<{ confessions: InboxConfession[]; unreadCount: number }>(
        "/api/inbox",
      ),
  });
  const myQuery = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });

  if (query.isPending)
    return (
      <View style={[styles.screen, { backgroundColor: palette.bg }]}>
        <View style={styles.listContent}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={86} radius={14} />
          ))}
        </View>
      </View>
    );
  if (query.isError) {
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );
  }

  const all = query.data.confessions;
  const visible = all.filter((c) =>
    filter === "all" ? true : filter === "unread" ? !c.isRead : c.isFavorite,
  );
  const linkSlug = myQuery.data?.profile.linkSlug;
  const myLink = linkSlug ? `${SITE_ORIGIN}/c/${linkSlug}` : null;

  async function onCopyLink() {
    if (!myLink) return;
    const outcome = await copyLinkToClipboard(myLink);
    if (outcome.status === "copied") showToast("Your confession link copied.");
    else if (outcome.status === "error") showToast(outcome.message);
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <View style={styles.chipsRow}>
        {FILTERS.map((f) => (
          <Pressable
            key={f.key}
            onPress={() => setFilter(f.key)}
            style={[
              styles.chip,
              {
                backgroundColor:
                  filter === f.key ? palette.primary : palette.chip,
                borderColor:
                  filter === f.key ? palette.primary : palette.border,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: filter === f.key ? "#fff" : palette.text,
                  fontWeight: filter === f.key ? "700" : "500",
                },
              ]}
            >
              {f.label}
              {f.key === "unread" && query.data.unreadCount > 0
                ? ` (${query.data.unreadCount})`
                : ""}
            </Text>
          </Pressable>
        ))}
      </View>

      <FlatList
        data={visible}
        keyExtractor={(c) => c.id}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => {
              void query.refetch();
            }}
            tintColor={palette.primary}
          />
        }
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          all.length === 0 ? (
            <EmptyState
              glyph="comment"
              title="No confessions yet"
              body="Share your personal link and confessions sent to you will land here — always anonymous."
              actionLabel={myLink ? "Copy my confession link" : undefined}
              onAction={myLink ? onCopyLink : undefined}
            >
              {myLink ? (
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
                    {myLink}
                  </Text>
                </View>
              ) : null}
            </EmptyState>
          ) : (
            <EmptyState
              glyph="search"
              title="Nothing here"
              body="Nothing under this filter yet."
            />
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/inbox/${item.id}`)}
            style={[
              styles.row,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.rowTop}>
              {!item.isRead && (
                <View
                  style={[styles.dot, { backgroundColor: palette.primary }]}
                />
              )}
              <Text
                numberOfLines={2}
                style={[
                  styles.rowBody,
                  {
                    color: palette.text,
                    fontWeight: item.isRead ? "400" : "700",
                  },
                ]}
              >
                {item.body}
              </Text>
              {item.isFavorite && (
                <Glyph name="star" size={15} color="#F59E0B" filled />
              )}
            </View>
            <View style={styles.rowMeta}>
              <Text style={[styles.metaText, { color: palette.muted }]}>
                {timeAgo(item.createdAt)}
                {item.replyCount > 0
                  ? ` · ${item.replyCount} ${item.replyCount === 1 ? "reply" : "replies"}`
                  : ""}
              </Text>
              {item.reaction && (
                <Text style={styles.reactionChip}>{item.reaction}</Text>
              )}
            </View>
          </Pressable>
        )}
      />
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  chipsRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  chipText: { fontSize: 13 },
  listContent: { padding: 16, gap: 10, paddingBottom: 32 },
  row: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  rowTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  rowBody: { flex: 1, fontSize: 14.5, lineHeight: 20 },
  rowMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  metaText: { fontSize: 12 },
  reactionChip: { fontSize: 15 },
  linkBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    alignSelf: "stretch",
  },
  linkText: { fontSize: 12.5, textAlign: "center" },
});
