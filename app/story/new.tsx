import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { apiFetch, type CloseFriendCandidate } from "../../lib/api";
import { GradientView, Icon } from "../../lib/components";
import {
  pickMediaFromLibrary,
  uploadMedia,
  type PickedMedia,
} from "../../lib/media";
import { safetyProblem } from "../../lib/safety";
import {
  storyGradientKeys,
  storyGradientPair,
  theme,
} from "../../lib/theme";

const MAX = 140;

export default function NewStory() {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [gradientKey, setGradientKey] = useState<string>("sunset");
  const [audience, setAudience] = useState<"everyone" | "close_friends">(
    "everyone",
  );
  const [pollOn, setPollOn] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [photo, setPhoto] = useState<PickedMedia | null>(null);
  const [uploaded, setUploaded] = useState<{
    mediaUrl: string;
    mediaType: "image" | "video";
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The audience selector only appears once the user HAS close friends.
  const cfQuery = useQuery({
    queryKey: ["close-friends"],
    queryFn: () =>
      apiFetch<{ friends: CloseFriendCandidate[] }>("/api/close-friends"),
  });
  const closeFriendCount = cfQuery.data?.friends.length ?? 0;

  const create = useMutation({
    mutationFn: async () => {
      let mediaPayload = uploaded;
      if (photo && !mediaPayload) {
        setUploading(true);
        setProgress(null);
        try {
          mediaPayload = await uploadMedia(photo, (p) => setProgress(p));
          setUploaded(mediaPayload);
        } finally {
          setUploading(false);
        }
      }
      return apiFetch("/api/stories", {
        method: "POST",
        body: JSON.stringify({
          text: text.trim(),
          gradientKey,
          audience,
          ...(pollOn
            ? {
                poll: {
                  question: pollQuestion.trim(),
                  options: pollOptions.map((o) => o.trim()),
                },
              }
            : {}),
          ...(mediaPayload ?? {}),
        }),
      });
    },
    onSuccess: async () => {
      // Force the stories row to pick up the new story right away (the
      // Home screen also refetches on focus as a second safety net).
      queryClient.invalidateQueries({ queryKey: ["stories"] });
      await queryClient.refetchQueries({ queryKey: ["stories"] });
      router.back();
    },
    onError: (e) => setError((e as Error).message),
  });

  async function onPickPhoto() {
    setError(null);
    try {
      const picked = await pickMediaFromLibrary({ imagesOnly: true });
      if (!picked) return;
      setPhoto(picked);
      setUploaded(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function onPost() {
    setError(null);
    if (!photo && text.trim().length < 1)
      return setError("Write something, or add a photo.");
    if (text.trim().length > 0) {
      const problem = safetyProblem(text);
      if (problem) return setError(problem);
    }
    if (pollOn) {
      if (pollQuestion.trim().length < 1)
        return setError("Give your poll a question.");
      const qProblem = safetyProblem(pollQuestion);
      if (qProblem) return setError(qProblem);
      const opts = pollOptions.map((o) => o.trim());
      if (opts.some((o) => o.length < 1))
        return setError("Fill in every poll option.");
      if (new Set(opts).size !== opts.length)
        return setError("Poll options must be different from each other.");
      for (const o of opts) {
        const oProblem = safetyProblem(o);
        if (oProblem) return setError(oProblem);
      }
    }
    create.mutate();
  }

  const pair = storyGradientPair(gradientKey);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: 20, gap: 16 }}
    >
      <Text style={styles.hint}>
        A story disappears in 24 hours — a short text card, or your own
        photo with a caption. Keep it about your own feelings — no names,
        contact details, or locations (the app blocks them automatically).
      </Text>

      {/* Live preview */}
      {photo ? (
        <View style={styles.photoPreviewWrap}>
          <Image
            source={{ uri: photo.uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <Text style={styles.previewWordmark}>Crush IG</Text>
          {text.trim() ? (
            <View style={styles.photoCaptionWrap}>
              <Text style={styles.photoCaption}>{text.trim()}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <GradientView colors={pair} style={styles.preview} horizontal={false}>
          <Text style={styles.previewWordmark}>Crush IG</Text>
          <Text style={styles.previewText}>
            {text.trim() || "Your story text…"}
          </Text>
        </GradientView>
      )}

      {/* Photo attach */}
      {photo ? (
        <View style={styles.photoMetaRow}>
          <Text style={styles.photoMeta}>
            Photo attached{uploaded ? " · uploaded" : ""}
          </Text>
          <Pressable
            onPress={() => {
              setPhoto(null);
              setUploaded(null);
            }}
            hitSlop={8}
          >
            <Text style={styles.removePhoto}>Remove</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable style={styles.photoBtn} onPress={onPickPhoto}>
          <Icon name="plus" size={16} color={theme.text} />
          <Text style={styles.photoBtnText}>Add photo</Text>
        </Pressable>
      )}
      <Text style={styles.mediaSafety}>
        Only post your own photos or ones you have permission to share.
        Never post someone else to identify them.
      </Text>

      <TextInput
        style={styles.input}
        placeholder={
          photo ? "Add a caption (optional)…" : "Say it in a line or two…"
        }
        placeholderTextColor={theme.muted}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={MAX}
      />
      <Text style={styles.counter}>
        {text.length}/{MAX}
      </Text>
      {error && <Text style={styles.error}>{error}</Text>}

      {/* Audience — the Close friends option appears once the user has
          at least one close friend (managed in Settings). */}
      {closeFriendCount > 0 && (
        <>
          <Text style={styles.label}>Who can see this</Text>
          <View style={styles.audienceRow}>
            <Pressable
              style={[
                styles.audienceChip,
                audience === "everyone" && styles.audienceChipActive,
              ]}
              onPress={() => setAudience("everyone")}
            >
              <Text
                style={[
                  styles.audienceChipText,
                  audience === "everyone" && styles.audienceChipTextActive,
                ]}
              >
                Everyone
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.audienceChip,
                audience === "close_friends" && styles.cfChipActive,
              ]}
              onPress={() => setAudience("close_friends")}
            >
              <Text
                style={[
                  styles.audienceChipText,
                  audience === "close_friends" &&
                    styles.audienceChipTextActive,
                ]}
              >
                ★ Close friends ({closeFriendCount})
              </Text>
            </Pressable>
          </View>
        </>
      )}

      {/* Optional poll */}
      <Pressable
        style={styles.pollToggle}
        onPress={() => setPollOn((v) => !v)}
      >
        <Text style={styles.pollToggleText}>
          {pollOn ? "✕ Remove poll" : "＋ Add a poll"}
        </Text>
      </Pressable>
      {pollOn && (
        <View style={styles.pollBox}>
          <TextInput
            style={styles.input}
            placeholder="Ask a question…"
            placeholderTextColor={theme.muted}
            value={pollQuestion}
            onChangeText={setPollQuestion}
            maxLength={140}
          />
          {pollOptions.map((option, i) => (
            <View key={i} style={styles.pollOptionRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder={`Option ${i + 1}`}
                placeholderTextColor={theme.muted}
                value={option}
                onChangeText={(t) =>
                  setPollOptions((prev) =>
                    prev.map((o, j) => (j === i ? t : o)),
                  )
                }
                maxLength={40}
              />
              {pollOptions.length > 2 && (
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    setPollOptions((prev) =>
                      prev.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Text style={styles.removePhoto}>Remove</Text>
                </Pressable>
              )}
            </View>
          ))}
          {pollOptions.length < 4 && (
            <Pressable
              hitSlop={6}
              onPress={() => setPollOptions((prev) => [...prev, ""])}
            >
              <Text style={styles.addOption}>+ Add option</Text>
            </Pressable>
          )}
        </View>
      )}

      {!photo && (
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
        </>
      )}

      <Pressable
        style={[styles.buttonWrap, create.isPending && styles.disabled]}
        onPress={onPost}
        disabled={create.isPending}
      >
        <GradientView colors={theme.gradient} style={styles.button}>
          <Text style={styles.buttonText}>
            {uploading
              ? progress != null
                ? `Uploading… ${progress}%`
                : "Uploading…"
              : create.isPending
                ? "Posting…"
                : "Add to your story"}
          </Text>
        </GradientView>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  hint: { color: theme.muted, lineHeight: 20, fontSize: 13 },
  photoPreviewWrap: {
    borderRadius: 20,
    overflow: "hidden",
    minHeight: 320,
    padding: 20,
    justifyContent: "space-between",
    backgroundColor: theme.surfaceAlt,
  },
  photoCaptionWrap: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  photoCaption: { color: "#fff", fontWeight: "700", fontSize: 17, lineHeight: 23 },
  photoBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 13,
  },
  photoBtnText: { color: theme.text, fontWeight: "700", fontSize: 14 },
  photoMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  photoMeta: { color: theme.muted, fontSize: 13 },
  removePhoto: { color: theme.error, fontWeight: "700", fontSize: 13 },
  mediaSafety: { color: theme.muted, fontSize: 12, lineHeight: 17 },
  preview: {
    borderRadius: 20,
    padding: 20,
    minHeight: 240,
    justifyContent: "space-between",
  },
  previewWordmark: { color: "#fff", fontWeight: "800", fontSize: 16 },
  previewText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 26,
    lineHeight: 34,
  },
  input: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: theme.text,
    minHeight: 76,
    textAlignVertical: "top",
  },
  counter: { color: theme.muted, fontSize: 12, textAlign: "right", marginTop: -10 },
  label: {
    color: theme.muted,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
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
  error: { color: theme.error },
  audienceRow: { flexDirection: "row", gap: 8 },
  audienceChip: {
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: theme.surface,
  },
  audienceChipActive: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  cfChipActive: { backgroundColor: "#16A34A", borderColor: "#16A34A" },
  audienceChipText: { color: theme.text, fontSize: 13, fontWeight: "600" },
  audienceChipTextActive: { color: "#fff", fontWeight: "700" },
  pollToggle: { alignSelf: "flex-start" },
  pollToggleText: { color: theme.primaryDark, fontWeight: "700", fontSize: 14 },
  pollBox: { gap: 10 },
  pollOptionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  addOption: { color: theme.primaryDark, fontWeight: "700", fontSize: 13 },
  buttonWrap: { borderRadius: 999, marginTop: 4 },
  button: {
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
  },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  disabled: { opacity: 0.6 },
});
