import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { apiFetch, type ConnectionProfile } from "../../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  GradientView,
  LoadingView,
  Toast,
  useToast,
} from "../../lib/components";
import { theme } from "../../lib/theme";

type Tab = "followers" | "following";

interface ConnectionsData {
  alias: string;
  type: Tab;
  profiles: ConnectionProfile[];
}

/**
 * Followers / Following list for any alias — reached by tapping the
 * counts on a profile. Rows carry the viewer's own follow state, so
 * Follow/Unfollow works inline; tapping a row opens that person's
 * own connections (the app has no separate profile screen — aliases
 * are browsed through Explore and these lists).
 */
export default function Connections() {
  const params = useLocalSearchParams<{ alias: string; tab?: string }>();
  const alias = decodeURIComponent(params.alias ?? "");
  const [tab, setTab] = useState<Tab>(
    params.tab === "following" ? "following" : "followers",
  );
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();

  const queryKey = ["connections", alias, tab];
  const query = useQuery({
    queryKey,
    queryFn: () =>
      apiFetch<ConnectionsData>(
        `/api/profiles/${encodeURIComponent(alias)}/connections?type=${tab}`,
      ),
    enabled: alias.length > 0,
  });

  const follow = useMutation({
    mutationFn: (target: string) =>
      apiFetch<{ following: boolean; followerCount: number }>(
        `/api/profiles/${encodeURIComponent(target)}/follow`,
        { method: "POST" },
      ),
    onMutate: async (target) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<ConnectionsData>(queryKey);
      if (prev) {
        queryClient.setQueryData<ConnectionsData>(queryKey, {
          ...prev,
          profiles: prev.profiles.map((p) =>
            p.alias === target ? { ...p, isFollowing: !p.isFollowing } : p,
          ),
        });
      }
      return { prev };
    },
    onError: (e, _target, context) => {
      if (context?.prev) queryClient.setQueryData(queryKey, context.prev);
      showToast((e as Error).message);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["my"] });
      queryClient.invalidateQueries({ queryKey: ["explore"] });
    },
  });

  return (
    <View style={styles.screen}>
      {/* Tabs */}
      <View style={styles.tabRow}>
        {(["followers", "following"] as Tab[]).map((t) => (
          <Pressable
            key={t}
            style={[styles.tab, tab === t && styles.tabActive]}
            onPress={() => setTab(t)}
          >
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === "followers" ? "Followers" : "Following"}
            </Text>
          </Pressable>
        ))}
      </View>

      {query.isPending ? (
        <LoadingView
          label={tab === "followers" ? "Loading followers…" : "Loading following…"}
        />
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : (
        <FlatList
          data={query.data.profiles}
          keyExtractor={(p) => p.alias}
          contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 32 }}
          ListEmptyComponent={
            <EmptyState
              glyph="user"
              title={
                tab === "followers" ? "No followers yet" : "Not following anyone yet"
              }
              body={
                tab === "followers"
                  ? `${alias} doesn't have any followers yet.`
                  : `${alias} isn't following anyone yet.`
              }
            />
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() =>
                router.push(
                  `/connections/${encodeURIComponent(item.alias)}?tab=followers`,
                )
              }
            >
              <AliasAvatar alias={item.alias} imageUrl={item.avatarUrl} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={styles.alias} numberOfLines={1}>
                  {item.alias}
                  {item.isMe ? " (you)" : ""}
                </Text>
                {item.bio ? (
                  <Text style={styles.bio} numberOfLines={1}>
                    {item.bio}
                  </Text>
                ) : null}
              </View>
              {!item.isMe && (
                <Pressable
                  onPress={() => follow.mutate(item.alias)}
                  disabled={follow.isPending}
                  hitSlop={6}
                >
                  {item.isFollowing ? (
                    <View style={styles.followingBtn}>
                      <Text style={styles.followingText}>Following</Text>
                    </View>
                  ) : (
                    <GradientView colors={theme.gradient} style={styles.followBtn}>
                      <Text style={styles.followText}>Follow</Text>
                    </GradientView>
                  )}
                </Pressable>
              )}
            </Pressable>
          )}
        />
      )}
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  tabRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  tabActive: { backgroundColor: theme.text, borderColor: theme.text },
  tabText: { color: theme.muted, fontWeight: "700", fontSize: 13.5 },
  tabTextActive: { color: theme.bg },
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
  alias: { fontSize: 14.5, fontWeight: "700", color: theme.text },
  bio: { color: theme.muted, fontSize: 12.5, marginTop: 2 },
  followBtn: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  followText: { color: "#fff", fontWeight: "700", fontSize: 12.5 },
  followingBtn: {
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: theme.surface,
  },
  followingText: { color: theme.text, fontWeight: "700", fontSize: 12.5 },
});
