import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useVideoPlayer, VideoView } from "expo-video";
import { router } from "expo-router";
import { useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { apiFetch } from "../../lib/api";
import { GradientView, Icon } from "../../lib/components";
import {
  pickMediaFromLibrary,
  uploadMedia,
  type PickedMedia,
} from "../../lib/media";
import { todaysPrompt } from "../../lib/prompts";
import { safetyProblem } from "../../lib/safety";
import {
  storyGradientKeys,
  storyGradientPair,
  theme,
} from "../../lib/theme";

const CATS = ["school", "college", "work", "social", "online", "other"];
const MOTIONS = [
  { key: "fade", label: "Fade" },
  { key: "slide", label: "Slide" },
  { key: "zoom", label: "Zoom" },
] as const;

type Mode = "post" | "reel";

/** Looping muted preview of a picked video in the composer. */
function MediaVideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={styles.mediaPreview}
      contentFit="cover"
      nativeControls={false}
    />
  );
}

export default function NewPost() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("post");
  const [targetLabel, setTargetLabel] = useState("");
  const [context, setContext] = useState("");
  const [category, setCategory] = useState("other");
  const [gradientKey, setGradientKey] = useState<string>("sunset");
  const [motion, setMotion] = useState<string>("fade");
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [uploaded, setUploaded] = useState<{
    mediaUrl: string;
    mediaType: "image" | "video";
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);
  const [promptAttached, setPromptAttached] = useState(false);
  const prompt = todaysPrompt();

  const create = useMutation({
    mutationFn: async () => {
      // Upload the picked file straight to Blob first (once — a failed
      // post submit can be retried without re-uploading), then create
      // the post with the returned URL.
      let mediaPayload = uploaded;
      if (media && !mediaPayload) {
        setUploading(true);
        setProgress(null);
        try {
          mediaPayload = await uploadMedia(media, (p) => setProgress(p));
          setUploaded(mediaPayload);
        } finally {
          setUploading(false);
        }
      }
      return apiFetch("/api/posts", {
        method: "POST",
        body: JSON.stringify({
          targetLabel,
          context,
          category,
          kind: mode,
          ...(promptAttached ? { promptText: prompt } : {}),
          ...(mode === "reel" && !media ? { motion, gradientKey } : {}),
          ...(mediaPayload ?? {}),
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["feed"] });
      queryClient.invalidateQueries({ queryKey: ["my"] });
      queryClient.invalidateQueries({ queryKey: ["explore"] });
      queryClient.invalidateQueries({ queryKey: ["reels"] });
      router.back();
    },
    onError: (e) => setError((e as Error).message),
  });

  async function onPickMedia() {
    setError(null);
    try {
      const picked = await pickMediaFromLibrary();
      if (!picked) return;
      setMedia(picked);
      setUploaded(null);
      // A video is a reel by nature — switch modes so it lands in the
      // Reels viewer instead of the text feed.
      if (picked.mediaType === "video" && mode === "post") setMode("reel");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function onRemoveMedia() {
    setMedia(null);
    setUploaded(null);
  }

  function onSubmit() {
    setError(null);
    setLabelError(null);
    setContextError(null);
    if (targetLabel.trim().length < 3)
      return setLabelError("Describe who it's about in a few words (vaguely!).");
    if (context.trim().length < 10)
      return setContextError(
        "Your confession needs a little more (10+ characters).",
      );
    const labelProblem = safetyProblem(targetLabel);
    if (labelProblem) return setLabelError(labelProblem);
    const contextProblem = safetyProblem(context);
    if (contextProblem) return setContextError(contextProblem);
    create.mutate();
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: 20, gap: 12 }}
    >
      {/* Segmented control: Confession | Reel | Story */}
      <View style={styles.segmentRow}>
        <Pressable
          style={[styles.segment, mode === "post" && styles.segmentActive]}
          onPress={() => setMode("post")}
        >
          <Text
            style={[
              styles.segmentText,
              mode === "post" && styles.segmentTextActive,
            ]}
          >
            Confession
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segment, mode === "reel" && styles.segmentActive]}
          onPress={() => setMode("reel")}
        >
          <Icon
            name="play"
            size={11}
            color={mode === "reel" ? theme.text : theme.muted}
          />
          <Text
            style={[
              styles.segmentText,
              mode === "reel" && styles.segmentTextActive,
            ]}
          >
            Reel
          </Text>
        </Pressable>
        <Pressable
          style={styles.segment}
          onPress={() => router.push("/story/new")}
        >
          <Text style={styles.segmentText}>Story</Text>
        </Pressable>
      </View>

      <Text style={styles.hint}>
        Describe them vaguely — “the girl in my 9am bio lecture”, never a name,
        place, or anything that could identify or locate them. Posts with
        contact details or locations are blocked automatically.
        {mode === "reel"
          ? " Reels are full-screen cards people swipe through in the Reels viewer."
          : ""}
      </Text>

      {/* Today's prompt — tap to answer it; the prompt is then shown
          as a label on the post. */}
      <Pressable
        style={[styles.promptChip, promptAttached && styles.promptChipOn]}
        onPress={() => setPromptAttached((v) => !v)}
      >
        <Text
          style={[
            styles.promptChipLabel,
            promptAttached && styles.promptChipTextOn,
          ]}
        >
          ✨ Today&apos;s prompt {promptAttached ? "· attached ✓" : "· tap to answer"}
        </Text>
        <Text
          style={[
            styles.promptChipText,
            promptAttached && styles.promptChipTextOn,
          ]}
        >
          {prompt}
        </Text>
      </Pressable>
      <Text style={styles.label}>Who is it about? (vague label)</Text>
      <TextInput
        style={styles.input}
        placeholder="e.g. the guy in my 9am bio lecture"
        placeholderTextColor={theme.muted}
        value={targetLabel}
        onChangeText={(t) => {
          setTargetLabel(t);
          setLabelError(null);
        }}
        maxLength={80}
      />
      {labelError && <Text style={styles.error}>{labelError}</Text>}
      <Text style={styles.label}>
        {mode === "reel" ? "Your reel text" : "Your confession"}
      </Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        placeholder="Say it like you'd say it to them…"
        placeholderTextColor={theme.muted}
        value={context}
        onChangeText={(t) => {
          setContext(t);
          setContextError(null);
        }}
        multiline
        maxLength={500}
      />
      {contextError && <Text style={styles.error}>{contextError}</Text>}
      <Text style={styles.label}>Category</Text>
      <View style={styles.chips}>
        {CATS.map((c) => (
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
      </View>

      {/* Media (the author's own photo/video) */}
      <Text style={styles.label}>Photo or video (optional)</Text>
      {media ? (
        <>
          {media.mediaType === "image" ? (
            <Image
              source={{ uri: media.uri }}
              style={styles.mediaPreview}
              resizeMode="cover"
            />
          ) : (
            <MediaVideoPreview uri={media.uri} />
          )}
          <View style={styles.mediaMetaRow}>
            <Text style={styles.mediaMeta}>
              {media.mediaType === "video" ? "Video" : "Photo"} attached
              {uploaded ? " · uploaded" : ""}
            </Text>
            <Pressable onPress={onRemoveMedia} hitSlop={8}>
              <Text style={styles.removeMedia}>Remove</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <Pressable style={styles.mediaBtn} onPress={onPickMedia}>
          <Icon name="plus" size={16} color={theme.text} />
          <Text style={styles.mediaBtnText}>Add photo or video</Text>
        </Pressable>
      )}
      <Text style={styles.mediaSafety}>
        Only post your own photos/videos or ones you have permission to
        share. Never post someone else to identify them.
      </Text>

      {mode === "reel" && !media && (
        <>
          <Text style={styles.label}>Gradient</Text>
          <View style={styles.gradientRow}>
            {storyGradientKeys.map((key) => (
              <Pressable
                key={key}
                onPress={() => setGradientKey(key)}
                style={[
                  styles.gradientChoice,
                  gradientKey === key && styles.gradientChoiceActive,
                ]}
              >
                <GradientView
                  colors={storyGradientPair(key)}
                  style={styles.gradientSwatch}
                />
                <Text style={styles.gradientName}>{key}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Motion</Text>
          <View style={styles.chips}>
            {MOTIONS.map((m) => (
              <Pressable
                key={m.key}
                style={[styles.chip, motion === m.key && styles.chipActive]}
                onPress={() => setMotion(m.key)}
              >
                <Text
                  style={[
                    styles.chipText,
                    motion === m.key && styles.chipTextActive,
                  ]}
                >
                  {m.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Live preview */}
          <Text style={styles.label}>Preview</Text>
          <GradientView
            colors={storyGradientPair(gradientKey)}
            style={styles.preview}
            horizontal={false}
          >
            <Text style={styles.previewLabel}>
              {targetLabel.trim() || "Who it's about…"}
            </Text>
            <Text style={styles.previewContext}>
              {context.trim() || "Your reel text will appear here."}
            </Text>
          </GradientView>
        </>
      )}

      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable
        onPress={onSubmit}
        disabled={create.isPending}
        style={create.isPending && styles.disabled}
      >
        <GradientView colors={theme.gradient} style={styles.button}>
          <Text style={styles.buttonText}>
            {uploading
              ? progress != null
                ? `Uploading… ${progress}%`
                : "Uploading…"
              : create.isPending
                ? "Posting…"
                : mode === "reel"
                  ? "Post reel"
                  : "Post confession"}
          </Text>
        </GradientView>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderColor: theme.border,
    borderWidth: 1,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 8,
    borderRadius: 9,
  },
  segmentActive: { backgroundColor: theme.surfaceAlt },
  segmentText: { color: theme.muted, fontWeight: "700", fontSize: 13 },
  segmentTextActive: { color: theme.text },
  hint: { color: theme.muted, lineHeight: 20, fontSize: 13 },
  promptChip: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 3,
  },
  promptChipOn: { borderColor: theme.primary, backgroundColor: theme.chip },
  promptChipLabel: {
    color: theme.primaryDark,
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  promptChipText: { color: theme.text, fontSize: 14.5, fontWeight: "600", lineHeight: 20 },
  promptChipTextOn: { color: theme.text },
  label: { fontWeight: "700", color: theme.text },
  input: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: theme.text,
  },
  multiline: { minHeight: 110, textAlignVertical: "top" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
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
  gradientRow: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  gradientChoice: { alignItems: "center", gap: 5, opacity: 0.65 },
  gradientChoiceActive: { opacity: 1 },
  gradientSwatch: { width: 44, height: 44, borderRadius: 22 },
  gradientName: {
    color: theme.text,
    fontSize: 11,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  mediaBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 14,
  },
  mediaBtnText: { color: theme.text, fontWeight: "700", fontSize: 14 },
  mediaSafety: { color: theme.muted, fontSize: 12, lineHeight: 17 },
  mediaPreview: {
    width: "100%",
    aspectRatio: 4 / 5,
    borderRadius: 16,
    backgroundColor: theme.surfaceAlt,
  },
  mediaMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  mediaMeta: { color: theme.muted, fontSize: 13 },
  removeMedia: { color: theme.error, fontWeight: "700", fontSize: 13 },
  preview: {
    borderRadius: 20,
    padding: 20,
    minHeight: 190,
    justifyContent: "flex-end",
    gap: 8,
  },
  previewLabel: { color: "#fff", fontWeight: "800", fontSize: 22, lineHeight: 28 },
  previewContext: { color: "#fff", fontSize: 14, lineHeight: 20 },
  error: { color: theme.error, fontSize: 13 },
  button: {
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4,
  },
  disabled: { opacity: 0.6 },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 15 },
});
