import { useVideoPlayer, VideoView } from "expo-video";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { FeedPost } from "./api";
import {
  AliasAvatar,
  BookmarkGlyph,
  GradientView,
  Icon,
  ShareActions,
  usePostToggles,
} from "./components";
import { categoryGradients, storyGradientPair, theme } from "./theme";

/**
 * One full-screen reel page, shared by the native pager (app/reels.tsx)
 * and the web scroll-snap scroller (app/reels.web.tsx). Three flavours:
 * a video reel (the author's own uploaded video, played full-screen),
 * a photo reel (full-bleed image), and the original text/gradient card.
 * The text block + right rail are shared across all three.
 */

/** Full-screen looping video that plays only while its page is active. */
function ReelVideo({
  uri,
  active,
  muted,
}: {
  uri: string;
  active: boolean;
  muted: boolean;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });

  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);

  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
    />
  );
}

/** Entrance animation for a reel card's text block, per its motion. */
function useEntranceStyle(motion: string, active: boolean) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return;
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 550,
      useNativeDriver: true,
    }).start();
  }, [anim, active]);

  if (motion === "slide") {
    return {
      opacity: anim,
      transform: [
        {
          translateY: anim.interpolate({
            inputRange: [0, 1],
            outputRange: [48, 0],
          }),
        },
      ],
    };
  }
  if (motion === "zoom") {
    return {
      opacity: anim,
      transform: [
        {
          scale: anim.interpolate({
            inputRange: [0, 1],
            outputRange: [0.9, 1],
          }),
        },
      ],
    };
  }
  // fade (default): a single soft fade-in, then hold.
  return { opacity: anim };
}

export function ReelPage({
  post,
  height,
  width,
  active = true,
}: {
  post: FeedPost;
  height: DimensionValue;
  width: DimensionValue;
  /** Restart the entrance animation when this page becomes the visible one. */
  active?: boolean;
}) {
  const toggles = usePostToggles(post);
  const insets = useSafeAreaInsets();
  // Bottom-anchored text must clear the Android navigation bar on
  // edge-to-edge (insets are ~0 on web, so 22 stands there).
  const bottomPad = Math.max(22, insets.bottom + 6);
  const [muted, setMuted] = useState(true);
  const colors = post.gradientKey
    ? storyGradientPair(post.gradientKey)
    : (categoryGradients[post.category] ?? categoryGradients.other);
  const entrance = useEntranceStyle(post.isReel ? post.motion : "fade", active);

  const isVideo = post.mediaType === "video" && !!post.mediaUrl;
  const isImage = post.mediaType === "image" && !!post.mediaUrl;

  const textBlock = (
    <Animated.View style={entrance}>
      {/* Author */}
      <View style={styles.authorRow}>
        <AliasAvatar alias={post.authorAlias} imageUrl={post.authorAvatarUrl} size={38} />
        <Text style={styles.authorAlias}>{post.authorAlias}</Text>
        {post.isReel && (
          <View style={styles.reelChip}>
            <Icon name="play" size={9} color="#fff" />
            <Text style={styles.reelChipText}>REEL</Text>
          </View>
        )}
      </View>

      <Text style={styles.label}>{post.targetLabel}</Text>
      <Text style={styles.context}>{post.context}</Text>
      <Text style={styles.claims}>
        {post.claimCount} claim{post.claimCount === 1 ? "" : "s"} ·{" "}
        {post.commentCount} comment{post.commentCount === 1 ? "" : "s"}
      </Text>
    </Animated.View>
  );

  const rail = (
    <View style={styles.rail}>
      <Pressable style={styles.railBtn} onPress={toggles.toggleHeart}>
        <Icon
          name="heart"
          size={32}
          filled={toggles.hearted}
          color={toggles.hearted ? theme.primary : "#fff"}
        />
        <Text style={styles.railCount}>{toggles.heartCount}</Text>
      </Pressable>
      <Pressable
        style={styles.railBtn}
        onPress={() => router.push(`/post/${post.id}`)}
      >
        <Icon name="comment" size={28} color="#fff" />
        <Text style={styles.railCount}>{post.commentCount}</Text>
      </Pressable>
      <Pressable style={styles.railBtn} onPress={toggles.toggleBookmark}>
        <BookmarkGlyph active={toggles.bookmarked} size={27} color="#fff" />
      </Pressable>
      <View style={styles.railBtn}>
        <ShareActions post={post} size={26} color="#fff" />
      </View>
      {isVideo && (
        <Pressable
          style={styles.railBtn}
          onPress={() => setMuted((m) => !m)}
          accessibilityLabel={muted ? "Unmute video" : "Mute video"}
        >
          <Icon
            name={muted ? "volumeMute" : "volume"}
            size={26}
            color="#fff"
          />
        </Pressable>
      )}
    </View>
  );

  // Media reels: the author's photo/video IS the page; text rides on a
  // bottom scrim so it stays readable over any frame.
  if (isVideo || isImage) {
    return (
      <View
        style={{
          height,
          width,
          backgroundColor: "#000",
          padding: 22,
          paddingBottom: bottomPad,
          justifyContent: "flex-end",
        }}
      >
        {isVideo ? (
          <ReelVideo uri={post.mediaUrl as string} active={active} muted={muted} />
        ) : (
          <Image
            source={{ uri: post.mediaUrl as string }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        )}
        <GradientView
          colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.62)"]}
          horizontal={false}
          style={styles.mediaScrim}
        />
        {textBlock}
        {rail}
      </View>
    );
  }

  return (
    <GradientView
      colors={colors}
      horizontal={false}
      style={{
        height,
        width,
        padding: 22,
        paddingBottom: bottomPad,
        justifyContent: "flex-end",
      }}
    >
      {textBlock}
      {rail}
    </GradientView>
  );
}

/** Header overlay (close button + title) shared by both reel scrollers. */
export function ReelsHeader() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.header, { paddingTop: insets.top + 16 }]}
      pointerEvents="box-none"
    >
      <Pressable
        style={styles.closeBtn}
        onPress={() => router.back()}
        hitSlop={10}
        accessibilityLabel="Close reels"
      >
        <Icon name="close" size={22} color="#fff" />
      </Pressable>
      <Text style={styles.headerTitle}>Reels</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mediaScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "55%",
  },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    zIndex: 10,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { color: "#fff", fontSize: 19, fontWeight: "800" },
  authorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
    paddingRight: 70,
  },
  authorAlias: { color: "#fff", fontWeight: "800", fontSize: 15 },
  reelChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  reelChipText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  label: {
    color: "#fff",
    fontSize: 30,
    fontWeight: "800",
    lineHeight: 38,
    paddingRight: 70,
    textShadowColor: "rgba(0,0,0,0.35)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  context: {
    color: "#fff",
    fontSize: 16,
    lineHeight: 23,
    marginTop: 10,
    paddingRight: 70,
  },
  claims: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12,
    marginTop: 12,
    paddingRight: 70,
  },
  rail: {
    position: "absolute",
    right: 14,
    bottom: 90,
    alignItems: "center",
    gap: 22,
  },
  railBtn: { alignItems: "center", gap: 3 },
  railCount: { color: "#fff", fontWeight: "700", fontSize: 13 },
});
