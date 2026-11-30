import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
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
  EmptyView,
  Glyph,
  GradientView,
  LoadingView,
  timeAgo,
} from "../../lib/components";
import { storyGradientPair, theme } from "../../lib/theme";

const STORY_MS = 5000;

export default function StoryViewer() {
  const params = useLocalSearchParams<{ authorAlias: string }>();
  const alias = decodeURIComponent(params.authorAlias ?? "");
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);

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

  // Auto-advance; close when the last story finishes.
  useEffect(() => {
    if (!story) return;
    const t = setTimeout(() => {
      if (index < stories.length - 1) setIndex(index + 1);
      else router.back();
    }, STORY_MS);
    return () => clearTimeout(t);
  }, [story, index, stories.length]);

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
            <View
              style={[
                styles.segmentFill,
                { width: i < index ? "100%" : i === index ? "55%" : "0%" },
              ]}
            />
          </View>
        ))}
      </View>

      {/* Header */}
      <View style={styles.header}>
        <AliasAvatar alias={group.alias} imageUrl={group.avatarUrl} size={34} />
        <Text style={styles.alias}>{group.alias}</Text>
        <Text style={styles.time}>{timeAgo(story.createdAt)}</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Glyph name="close" size={22} color="#fff" />
        </Pressable>
      </View>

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
