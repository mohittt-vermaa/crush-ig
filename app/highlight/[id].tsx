import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  apiFetch,
  type HighlightView,
  type StoryItem,
} from "../../lib/api";
import {
  AliasAvatar,
  ConfirmDeleteModal,
  EmptyView,
  Glyph,
  GradientView,
  LoadingView,
} from "../../lib/components";
import { StoryPollCard } from "../../lib/poll-card";
import { storyGradientPair, theme } from "../../lib/theme";

const STORY_MS = 5000;

interface HighlightData {
  highlight: HighlightView;
  owner: { alias: string; avatarUrl: string | null; isMine: boolean };
}

/**
 * Highlight viewer — the story viewer scoped to one highlight's
 * stories. Highlighted stories stay viewable here after their 24h
 * expiry. The owner gets rename / remove-story / delete controls.
 */
export default function HighlightViewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [index, setIndex] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const query = useQuery({
    queryKey: ["highlight", id],
    queryFn: () => apiFetch<HighlightData>(`/api/highlights/${id}`),
  });

  const stories: StoryItem[] = useMemo(
    () => query.data?.highlight.stories ?? [],
    [query.data],
  );
  const story = stories[Math.min(index, Math.max(stories.length - 1, 0))];
  const isMine = query.data?.owner.isMine ?? false;

  useEffect(() => {
    if (!story || confirmDelete || renameOpen) return;
    const t = setTimeout(() => {
      if (index < stories.length - 1) setIndex(index + 1);
      else router.back();
    }, STORY_MS);
    return () => clearTimeout(t);
  }, [story, index, stories.length, confirmDelete, renameOpen]);

  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!story || confirmDelete || renameOpen) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: STORY_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [story, confirmDelete, renameOpen, progress]);
  const activeWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["highlight", id] });
    queryClient.invalidateQueries({ queryKey: ["highlights"] });
  };

  const removeHighlight = useMutation({
    mutationFn: () =>
      apiFetch(`/api/highlights/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDelete(false);
      queryClient.invalidateQueries({ queryKey: ["highlights"] });
      router.back();
    },
  });
  const removeStory = useMutation({
    mutationFn: (storyId: string) =>
      apiFetch(`/api/highlights/${id}/stories`, {
        method: "DELETE",
        body: JSON.stringify({ storyId }),
      }),
    onSuccess: () => {
      setIndex(0);
      invalidate();
    },
  });
  const rename = useMutation({
    mutationFn: (title: string) =>
      apiFetch(`/api/highlights/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      }),
    onSuccess: () => {
      setRenameOpen(false);
      invalidate();
    },
  });

  if (query.isPending) return <LoadingView label="Loading highlight…" />;
  if (!query.data || !story) {
    return (
      <View style={styles.screen}>
        <EmptyView message="This highlight is empty or no longer exists." />
        <Pressable
          style={[styles.closeBtn, { top: insets.top + 16 }]}
          onPress={() => router.back()}
        >
          <Glyph name="close" size={22} />
        </Pressable>
      </View>
    );
  }

  const { highlight, owner } = query.data;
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

      <View style={styles.header}>
        <AliasAvatar alias={owner.alias} imageUrl={owner.avatarUrl} size={34} />
        <View>
          <Text style={styles.alias}>{owner.alias}</Text>
          <Text style={styles.highlightTitle}>{highlight.title}</Text>
        </View>
        {story.audience === "close_friends" && (
          <View style={styles.cfChip}>
            <Text style={styles.cfChipText}>★ Close friends</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Glyph name="close" size={22} color="#fff" />
        </Pressable>
      </View>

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

      {story.poll && (
        <View
          style={[
            styles.pollWrap,
            {
              bottom:
                Math.max(34, insets.bottom + 10) +
                (isPhoto && story.text ? 76 : 0) +
                (isMine ? 52 : 0),
            },
          ]}
        >
          <StoryPollCard
            storyId={story.id}
            poll={story.poll}
            onVoted={invalidate}
          />
        </View>
      )}

      {/* Owner controls */}
      {isMine && (
        <View
          style={[
            styles.ownerBar,
            { bottom: Math.max(16, insets.bottom + 4) },
          ]}
        >
          <Pressable
            style={styles.ownerBtn}
            onPress={() => {
              setTitleDraft(highlight.title);
              setRenameOpen(true);
            }}
          >
            <Text style={styles.ownerBtnText}>Rename</Text>
          </Pressable>
          <Pressable
            style={styles.ownerBtn}
            onPress={() => removeStory.mutate(story.id)}
            disabled={removeStory.isPending}
          >
            <Text style={styles.ownerBtnText}>Remove this story</Text>
          </Pressable>
          <Pressable
            style={styles.ownerBtn}
            onPress={() => setConfirmDelete(true)}
          >
            <Text style={[styles.ownerBtnText, { color: "#FCA5A5" }]}>
              Delete highlight
            </Text>
          </Pressable>
        </View>
      )}

      <ConfirmDeleteModal
        visible={confirmDelete}
        title="Delete this highlight?"
        message="The highlight will be removed from your profile. The stories themselves stay untouched."
        cancelLabel="Keep it"
        pending={removeHighlight.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => removeHighlight.mutate()}
      />

      <Modal
        visible={renameOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Rename highlight</Text>
            <TextInput
              style={styles.modalInput}
              value={titleDraft}
              onChangeText={setTitleDraft}
              maxLength={60}
              autoFocus
              placeholder="Highlight title…"
              placeholderTextColor={theme.muted}
            />
            <View style={styles.modalBtns}>
              <Pressable
                style={styles.modalBtnOutline}
                onPress={() => setRenameOpen(false)}
              >
                <Text style={{ color: theme.text, fontWeight: "600" }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modalBtnPrimary,
                  (rename.isPending || titleDraft.trim().length < 1) &&
                    styles.disabled,
                ]}
                disabled={rename.isPending || titleDraft.trim().length < 1}
                onPress={() => rename.mutate(titleDraft.trim())}
              >
                <Text style={styles.modalBtnPrimaryText}>
                  {rename.isPending ? "Saving…" : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Tap zones (below the owner bar) */}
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
  highlightTitle: { color: "rgba(255,255,255,0.85)", fontSize: 12 },
  cfChip: {
    backgroundColor: "#16A34A",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  cfChipText: { color: "#fff", fontSize: 11, fontWeight: "800" },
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
  pollWrap: { position: "absolute", left: 16, right: 16, zIndex: 6 },
  ownerBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    zIndex: 6,
  },
  ownerBtn: {
    backgroundColor: "rgba(0,0,0,0.5)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  ownerBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  tapLeft: { position: "absolute", left: 0, top: 90, bottom: 0, width: "32%", zIndex: 3 },
  tapRight: { position: "absolute", right: 0, top: 90, bottom: 0, width: "68%", zIndex: 3 },
  closeBtn: { position: "absolute", top: 16, right: 16 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 18,
    padding: 20,
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: theme.text },
  modalInput: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: theme.text,
  },
  modalBtns: { flexDirection: "row", gap: 10 },
  modalBtnPrimary: {
    flex: 1,
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: "center",
  },
  modalBtnPrimaryText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  modalBtnOutline: {
    flex: 1,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: "center",
  },
  disabled: { opacity: 0.5 },
});
