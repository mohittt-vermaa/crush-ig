import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import type { GenerateMetadataFunction } from "expo-router/server";
import { useCallback, useRef } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  apiFetch,
  type FeedPost,
  type MyData,
  type StoryGroup,
} from "../../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  Glyph,
  GradientRing,
  Icon,
  PostCard,
  PostCardSkeleton,
} from "../../lib/components";
import { genericSiteMetadata } from "../../lib/site-metadata";
import { theme } from "../../lib/theme";

/**
 * The (tabs) group index also answers to "/" in the server manifest, so
 * the generic preview card lives here as well as in app/index.tsx —
 * whichever route the server matches for the root URL emits it.
 * Server-only; stripped from the client bundle.
 */
export const generateMetadata: GenerateMetadataFunction = async (request) =>
  genericSiteMetadata(request);

export default function Home() {
  const listRef = useRef<FlatList<FeedPost>>(null);
  const query = useQuery({
    queryKey: ["feed"],
    queryFn: () => apiFetch<{ posts: FeedPost[] }>("/api/posts"),
  });
  const myQuery = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });
  const myAlias = myQuery.data?.profile.alias ?? "You";
  const myAvatarUrl = myQuery.data?.profile.avatarUrl ?? null;
  const storiesQuery = useQuery({
    queryKey: ["stories"],
    queryFn: () => apiFetch<{ groups: StoryGroup[] }>("/api/stories"),
  });

  // Returning to Home (e.g. after posting a story) always refreshes the
  // stories row, so a just-posted story shows up immediately.
  useFocusEffect(
    useCallback(() => {
      storiesQuery.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const groups = storiesQuery.data?.groups ?? [];
  const myGroup = groups.find((g) => g.isMine);
  const otherGroups = groups.filter((g) => !g.isMine);

  return (
    <View style={styles.screen}>
      {/* Top bar */}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            // Logo = home: jump back to the top and pull fresh posts.
            listRef.current?.scrollToOffset({ offset: 0, animated: true });
            query.refetch();
            storiesQuery.refetch();
          }}
          accessibilityRole="button"
          accessibilityLabel="Crush IG — back to the top of your feed"
          hitSlop={6}
        >
          <Text style={styles.wordmark}>
            Crush <Text style={styles.wordmarkAccent}>IG</Text>
          </Text>
        </Pressable>
        <View style={styles.topIcons}>
          <Pressable onPress={() => router.push("/activity")} hitSlop={10}>
            <Glyph name="heart" size={26} />
          </Pressable>
          <Pressable onPress={() => router.push("/(tabs)/chats")} hitSlop={10}>
            <Glyph name="chats" size={24} />
          </Pressable>
        </View>
      </View>

      {query.isPending ? (
        <View>
          {[0, 1, 2].map((i) => (
            <PostCardSkeleton key={i} />
          ))}
        </View>
      ) : query.isError ? (
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => query.refetch()}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={query.data.posts}
          keyExtractor={(p) => p.id}
          refreshing={query.isRefetching}
          onRefresh={() => {
            query.refetch();
            storiesQuery.refetch();
          }}
          ListHeaderComponent={
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.storiesRow}
            >
              {/* Your story: circle opens the viewer when you have an
                  active story (composer otherwise); the + badge always
                  opens the composer. Siblings, not nested pressables —
                  nesting breaks taps on web. */}
              <View style={styles.storyItem}>
                <View style={styles.myStoryWrap}>
                  <Pressable
                    onPress={() =>
                      myGroup
                        ? router.push(
                            `/story/${encodeURIComponent(myGroup.alias)}`,
                          )
                        : router.push("/story/new")
                    }
                  >
                    {myGroup ? (
                      <GradientRing
                        size={54}
                        colors={
                          myGroup.hasCloseFriends
                            ? ["#22C55E", "#15803D"]
                            : undefined
                        }
                      >
                        <AliasAvatar alias={myGroup.alias} imageUrl={myGroup.avatarUrl} size={54} />
                      </GradientRing>
                    ) : (
                      <AliasAvatar alias={myAlias} imageUrl={myAvatarUrl} size={58} />
                    )}
                  </Pressable>
                  <Pressable
                    style={styles.plusBadge}
                    onPress={() => router.push("/story/new")}
                    hitSlop={6}
                  >
                    <Icon name="plus" size={13} color="#fff" strokeWidth={3} />
                  </Pressable>
                </View>
                <Text style={styles.storyAlias} numberOfLines={1}>
                  Your story
                </Text>
              </View>

              {otherGroups.map((g) => (
                <Pressable
                  key={g.alias}
                  style={styles.storyItem}
                  onPress={() =>
                    router.push(`/story/${encodeURIComponent(g.alias)}`)
                  }
                >
                  {/* Green ring when the group has a close-friends story
                      (visible to me because I'm on their list). */}
                  <GradientRing
                    size={54}
                    colors={
                      g.hasCloseFriends ? ["#22C55E", "#15803D"] : undefined
                    }
                  >
                    <AliasAvatar alias={g.alias} imageUrl={g.avatarUrl} size={54} />
                  </GradientRing>
                  <Text style={styles.storyAlias} numberOfLines={1}>
                    {g.alias.split(" #")[0]}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          }
          ListEmptyComponent={
            <EmptyState
              glyph="heart"
              title="No confessions yet"
              body="Be the first to post one — it only takes a line or two."
              actionLabel="Write a confession"
              onAction={() => router.push("/post/new")}
            />
          }
          renderItem={({ item }) => (
            <PostCard
              post={item}
              onPress={() => router.push(`/post/${item.id}`)}
            />
          )}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  wordmark: {
    fontSize: 25,
    fontWeight: "800",
    color: theme.text,
    letterSpacing: -0.5,
  },
  wordmarkAccent: { color: theme.primary },
  topIcons: { flexDirection: "row", alignItems: "center", gap: 20 },
  storiesRow: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 16,
  },
  // 78 wide (was 68): at 68 the own-story label truncated to
  // "Your sto…" on Android — "Your story" now fits fully, and short
  // alias names get the same headroom.
  storyItem: { alignItems: "center", gap: 5, width: 78 },
  myStoryWrap: { position: "relative" },
  storyAlias: { color: theme.muted, fontSize: 11, maxWidth: 78 },
  plusBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: theme.primary,
    borderColor: theme.bg,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
