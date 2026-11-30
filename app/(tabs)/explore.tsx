import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  apiFetch,
  type ExploreAlias,
  type FeedPost,
} from "../../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  Glyph,
  GradientView,
  GridSkeleton,
  PostTile,
  Toast,
  useToast,
} from "../../lib/components";
import { categories, theme } from "../../lib/theme";

interface ExploreData {
  posts: FeedPost[];
  aliases: ExploreAlias[];
}

export default function Explore() {
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [trending, setTrending] = useState(false);

  // Live search: debounce the box (~250ms) into the query key and filter
  // as the user types — no Enter needed.
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const query = useQuery({
    queryKey: ["explore", q, category, trending],
    queryFn: () => {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (category !== "all") params.set("category", category);
      if (trending) params.set("sort", "trending");
      const qs = params.toString();
      return apiFetch<ExploreData>(`/api/explore${qs ? `?${qs}` : ""}`);
    },
    // Keep showing the previous results while the new search loads, so
    // typing filters the grid in place instead of blanking the screen.
    placeholderData: keepPreviousData,
  });

  const follow = useMutation({
    mutationFn: (alias: string) =>
      apiFetch<{ following: boolean; followerCount: number }>(
        `/api/profiles/${encodeURIComponent(alias)}/follow`,
        { method: "POST" },
      ),
    // Optimistic: flip the button + count instantly, revert on error.
    onMutate: async (alias) => {
      await queryClient.cancelQueries({ queryKey: ["explore"] });
      const snapshots = queryClient.getQueriesData<ExploreData>({
        queryKey: ["explore"],
      });
      queryClient.setQueriesData<ExploreData>(
        { queryKey: ["explore"] },
        (old) =>
          old
            ? {
                ...old,
                aliases: old.aliases.map((a) =>
                  a.alias === alias
                    ? {
                        ...a,
                        followedByMe: !a.followedByMe,
                        followerCount:
                          a.followerCount + (a.followedByMe ? -1 : 1),
                      }
                    : a,
                ),
              }
            : old,
      );
      return { snapshots };
    },
    onError: (e, _alias, context) => {
      context?.snapshots.forEach(([key, data]) => {
        queryClient.setQueryData(key, data);
      });
      // The optimistic flip rolls back — say why, don't fail silently.
      showToast((e as Error).message);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["explore"] });
      queryClient.invalidateQueries({ queryKey: ["my"] });
    },
  });

  const aliases = query.data?.aliases ?? [];

  return (
    <View style={styles.screen}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Explore</Text>
        <Pressable
          style={styles.reelsBtn}
          onPress={() => router.push("/reels")}
          hitSlop={8}
        >
          <Glyph name="play" size={14} color="#fff" />
          <Text style={styles.reelsBtnText}>Reels</Text>
        </Pressable>
      </View>

      <View style={styles.searchBox}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search confessions or aliases…"
          placeholderTextColor={theme.muted}
          value={text}
          onChangeText={setText}
          returnKeyType="search"
        />
      </View>

      {/* Category filters live here (kept off Home to keep it clean) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        style={styles.chipsWrap}
      >
        <Pressable
          style={[styles.chip, trending && styles.chipActive]}
          onPress={() => setTrending((t) => !t)}
        >
          <Text
            style={[styles.chipText, trending && styles.chipTextActive]}
          >
            🔥 Trending
          </Text>
        </Pressable>
        {categories.map((c) => (
          <Pressable
            key={c}
            style={[styles.chip, category === c && styles.chipActive]}
            onPress={() => setCategory(c)}
          >
            <Text
              style={[
                styles.chipText,
                category === c && styles.chipTextActive,
              ]}
            >
              {c}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {query.isPending ? (
        <GridSkeleton count={15} />
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : (
        <FlatList
          data={query.data.posts}
          keyExtractor={(p) => p.id}
          numColumns={3}
          refreshing={query.isRefetching}
          onRefresh={() => query.refetch()}
          ListHeaderComponent={
            aliases.length > 0 ? (
              <View style={styles.aliasSection}>
                {/* alias matches */}
                <Text style={styles.aliasHeading}>Aliases</Text>
                {aliases.map((a) => (
                  <View key={a.alias} style={styles.aliasRow}>
                    <Pressable
                      style={styles.aliasMain}
                      onPress={() =>
                        router.push(
                          `/connections/${encodeURIComponent(a.alias)}?tab=followers`,
                        )
                      }
                    >
                      <AliasAvatar alias={a.alias} imageUrl={a.avatarUrl} size={42} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.aliasName}>{a.alias}</Text>
                        <Text style={styles.aliasMeta} numberOfLines={1}>
                          {a.followerCount} follower
                          {a.followerCount === 1 ? "" : "s"} · {a.postCount}{" "}
                          post{a.postCount === 1 ? "" : "s"}
                          {a.bio ? ` · ${a.bio}` : ""}
                        </Text>
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => follow.mutate(a.alias)}
                      disabled={follow.isPending}
                    >
                      {a.followedByMe ? (
                        <View style={styles.followingBtn}>
                          <Text style={styles.followingText}>Following</Text>
                        </View>
                      ) : (
                        <GradientView
                          colors={theme.gradient}
                          style={styles.followBtn}
                        >
                          <Text style={styles.followText}>Follow</Text>
                        </GradientView>
                      )}
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            q || category !== "all" || trending ? (
              <EmptyState
                glyph="search"
                title="No matches"
                body={
                  q
                    ? `Nothing matches “${q}” yet — try another word or filter.`
                    : "Nothing under this filter yet — try another one."
                }
                actionLabel="Clear search & filters"
                onAction={() => {
                  setText("");
                  setQ("");
                  setCategory("all");
                  setTrending(false);
                }}
              />
            ) : (
              <EmptyState
                glyph="compass"
                title="Nothing to explore yet"
                body="Be the first to confess — your post will show up here."
                actionLabel="Write a confession"
                onAction={() => router.push("/post/new")}
              />
            )
          }
          renderItem={({ item }) => (
            <PostTile
              post={item}
              onPress={() => router.push(`/post/${item.id}`)}
            />
          )}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      )}
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
    marginTop: 14,
  },
  title: { fontSize: 24, fontWeight: "800", color: theme.text },
  reelsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  reelsBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  searchBox: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 14,
  },
  searchInput: { color: theme.text, fontSize: 15, paddingVertical: 11 },
  chipsWrap: { flexGrow: 0, marginTop: 10, marginBottom: 10 },
  chips: { paddingHorizontal: 16, gap: 8, alignItems: "center" },
  chip: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  chipActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  chipText: { color: theme.text, fontSize: 13, textTransform: "capitalize" },
  chipTextActive: { color: "#fff", fontWeight: "700" },
  aliasSection: { paddingHorizontal: 16, paddingBottom: 6 },
  aliasHeading: {
    color: theme.text,
    fontWeight: "800",
    fontSize: 15,
    marginBottom: 8,
  },
  aliasRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  aliasMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  aliasName: { color: theme.text, fontWeight: "700", fontSize: 14 },
  aliasMeta: { color: theme.muted, fontSize: 12 },
  followBtn: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
    alignItems: "center",
  },
  followText: { color: "#fff", fontWeight: "700", fontSize: 12 },
  followingBtn: {
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
    backgroundColor: theme.surface,
  },
  followingText: { color: theme.text, fontWeight: "700", fontSize: 12 },
});
