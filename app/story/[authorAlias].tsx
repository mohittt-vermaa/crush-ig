import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiFetch, type StoryGroup } from "../../lib/api";
import {
  AliasAvatar,
  ConfirmDeleteModal,
  EmptyView,
  Glyph,
  GradientView,
  LoadingView,
  timeAgo,
} from "../../lib/components";
import { StoryPollCard } from "../../lib/poll-card";
import { storyGradientPair, theme } from "../../lib/theme";

const STORY_MS = 5000;

export default function StoryViewer() {
  const params = useLocalSearchParams<{ authorAlias: string }>();
  const alias = decodeURIComponent(params.authorAlias ?? "");
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["stories"],
    queryFn: () => apiFetch<{ groups: StoryGroup[] }>("/api/stories"),
  });

  const group = useMemo(
    () => query.data?.groups.find((g) => g.alias === alias),
    [query.data, alias],
  );
  const stories = group?.stories ?? [];
  const story = stories[Math.min(index, Math.max(stories.length - 1, 0))];

  // Auto-advance; close when the last story finishes. Paused while the
  // delete confirmation is up.
  useEffect(() => {
    if (!story || confirmDelete) return;
    const t = setTimeout(() => {
      if (index < stories.length - 1) setIndex(index + 1);
      else router.back();
    }, STORY_MS);
    return () => clearTimeout(t);
  }, [story, index, stories.length, confirmDelete]);

  // Progress bar for the active segment: animates 0→100% over the same
  // STORY_MS window as the auto-advance timer, resetting on story change.
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!story || confirmDelete) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: STORY_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [story, confirmDelete, progress]);
  const activeWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  const remove = useMutation({
    mutationFn: (storyId: string) =>
      apiFetch(`/api/stories?id=${storyId}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDelete(false);
      queryClient.invalidateQueries({ queryKey: ["stories"] });
      router.back();
    },
  });

  if (query.isPending) return <LoadingView label="Loading story…" />;
  if (!group || !story) {
    return (
      <View style={styles.screen}>
        <EmptyView message="This story has expired or doesn't exist anymore." />
        <Pressable
          style={[styles.closeBtn, { top: insets.top + 16 }]}
          onPress={() => router.back()}
        >
          <Glyph name="close" size={22} />
        </Pressable>
      </View>
    );
  }

  const pair = storyGradientPair(story.gradientKey);
  const isPhoto = story.mediaType === "image" && !!story.mediaUrl;

  return (
    <View style={[styles.screen, { height }]}>
      {isPhoto ? (
        <Image
          source={{ uri: story.mediaUrl as string }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : (
        <GradientView colors={pair} style={StyleSheet.absoluteFill} horizontal={false} />
      )}

      {/* Progress segments — padded below the status bar (full-screen
          viewer, no native header; edge-to-edge Android). */}
      <View style={[styles.segments, { paddingTop: insets.top + 14 }]}>
        {stories.map((s, i) => (
          <View key={s.id} style={styles.segmentTrack}>
            {i === index ? (
              <Animated.View
                style={[styles.segmentFill, { width: activeWidth }]}
              />
            ) : (
              <View
                style={[
                  styles.segmentFill,
                  { width: i < index ? "100%" : "0%" },
                ]}
              />
            )}
          </View>
        ))}
      </View>

      {/* Header */}
      <View style={styles.header}>
        <AliasAvatar alias={group.alias} imageUrl={group.avatarUrl} size={34} />
        <Text style={styles.alias}>{group.alias}</Text>
        <Text style={styles.time}>{timeAgo(story.createdAt)}</Text>
        {story.audience === "close_friends" && (
          <View style={styles.cfChip}>
            <Text style={styles.cfChipText}>★ Close friends</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        {group.isMine ? (
          <Pressable
            onPress={() => setConfirmDelete(true)}
            hitSlop={10}
            style={styles.deleteBtn}
          >
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Glyph name="close" size={22} color="#fff" />
        </Pressable>
      </View>

      <ConfirmDeleteModal
        visible={confirmDelete}
        title="Delete this story?"
        message="The story will be removed right away instead of expiring on its own. This can't be undone."
        cancelLabel="Keep it"
        pending={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate(story.id)}
      />

      {/* Story text: centered on gradient stories; a caption bar at the
          bottom on photo stories. */}
      {isPhoto ? (
        story.text ? (
          <View
            style={[
              styles.captionBar,
              { bottom: Math.max(34, insets.bottom + 10) },
            ]}
          >
            <Text style={styles.captionText}>{story.text}</Text>
          </View>
        ) : null
      ) : (
        <View style={styles.body}>
          <Text style={styles.storyText}>{story.text}</Text>
        </View>
      )}

      {/* Poll (above the tap zones so its buttons stay tappable) */}
      {story.poll && (
        <View
          style={[
            styles.pollWrap,
            {
              bottom:
                Math.max(34, insets.bottom + 10) + (isPhoto && story.text ? 76 : 0),
            },
          ]}
        >
          <StoryPollCard
            storyId={story.id}
            poll={story.poll}
            onVoted={() =>
              queryClient.invalidateQueries({ queryKey: ["stories"] })
            }
          />
        </View>
      )}

      {/* Tap zones */}
      <Pressable
        style={styles.tapLeft}
        onPress={() => (index > 0 ? setIndex(index - 1) : undefined)}
      />
      <Pressable
        style={styles.tapRight}
        onPress={() =>
          index < stories.length - 1 ? setIndex(index + 1) : router.back()
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg, position: "relative" },
  segments: {
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 12,
    paddingTop: 14,
    zIndex: 5,
  },
  segmentTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.35)",
    overflow: "hidden",
  },
  segmentFill: { height: "100%", backgroundColor: "#fff" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    zIndex: 5,
  },
  alias: { color: "#fff", fontWeight: "800", fontSize: 14 },
  time: { color: "rgba(255,255,255,0.85)", fontSize: 12 },
  cfChip: {
    backgroundColor: "#16A34A",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  cfChipText: { color: "#fff", fontSize: 11, fontWeight: "800" },
  pollWrap: { position: "absolute", left: 16, right: 16, zIndex: 6 },
  deleteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  deleteText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    zIndex: 2,
  },
  storyText: {
    color: "#fff",
    fontSize: 30,
    fontWeight: "800",
    lineHeight: 40,
    textAlign: "center",
    textShadowColor: "rgba(0,0,0,0.3)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  captionBar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 34,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    zIndex: 2,
  },
  captionText: { color: "#fff", fontSize: 17, fontWeight: "700", lineHeight: 23 },
  tapLeft: { position: "absolute", left: 0, top: 90, bottom: 0, width: "32%", zIndex: 3 },
  tapRight: { position: "absolute", right: 0, top: 90, bottom: 0, width: "68%", zIndex: 3 },
  closeBtn: { position: "absolute", top: 16, right: 16 },
});
