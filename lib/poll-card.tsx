import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { apiFetch, type StoryPoll } from "./api";

/**
 * A story poll, rendered over the story viewer. Before voting (and for
 * non-authors) the options are plain buttons and NO counts are shown —
 * the API hides them. After voting (and always for the author) the
 * options become percentage bars, with the viewer's own vote marked.
 */
export function StoryPollCard({
  storyId,
  poll,
  onVoted,
}: {
  storyId: string;
  poll: StoryPoll;
  /** Called with the updated poll after a successful vote. */
  onVoted?: (poll: StoryPoll) => void;
}) {
  const [current, setCurrent] = useState<StoryPoll>(poll);
  const [error, setError] = useState<string | null>(null);

  // Keep in sync when the viewer moves to another story.
  const [seenId, setSeenId] = useState(poll.id);
  if (poll.id !== seenId) {
    setSeenId(poll.id);
    setCurrent(poll);
  }

  const vote = useMutation({
    mutationFn: (optionId: string) =>
      apiFetch<{ poll: StoryPoll }>(`/api/stories/${storyId}/poll/vote`, {
        method: "POST",
        body: JSON.stringify({ optionId }),
      }),
    onSuccess: (data) => {
      setCurrent(data.poll);
      setError(null);
      onVoted?.(data.poll);
    },
    onError: (e) => setError((e as Error).message),
  });

  const revealed = current.totalVotes !== null;

  return (
    <View style={styles.card}>
      <Text style={styles.question}>{current.question}</Text>
      {current.options.map((option) => {
        if (!revealed) {
          return (
            <Pressable
              key={option.id}
              style={[styles.optionBtn, vote.isPending && styles.disabled]}
              disabled={vote.isPending}
              onPress={() => vote.mutate(option.id)}
            >
              <Text style={styles.optionBtnText}>{option.text}</Text>
            </Pressable>
          );
        }
        const percent = option.percent ?? 0;
        const isMine = current.myVoteOptionId === option.id;
        return (
          <View key={option.id} style={styles.barRow}>
            <View
              style={[styles.barFill, { width: `${percent}%` }]}
            />
            <Text style={styles.barText}>
              {option.text}
              {isMine ? " ✓" : ""}
            </Text>
            <Text style={styles.barPercent}>{percent}%</Text>
          </View>
        );
      })}
      {revealed ? (
        <Text style={styles.total}>
          {current.totalVotes} vote{current.totalVotes === 1 ? "" : "s"}
        </Text>
      ) : (
        <Text style={styles.total}>Tap to vote — results show after</Text>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  question: { color: "#fff", fontSize: 16, fontWeight: "800", lineHeight: 22 },
  optionBtn: {
    borderColor: "rgba(255,255,255,0.7)",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  optionBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  barRow: {
    position: "relative",
    borderColor: "rgba(255,255,255,0.35)",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
  },
  barFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  barText: { color: "#fff", fontWeight: "700", fontSize: 14, flex: 1 },
  barPercent: { color: "#fff", fontWeight: "800", fontSize: 14 },
  total: { color: "rgba(255,255,255,0.8)", fontSize: 12 },
  error: { color: "#FCA5A5", fontSize: 12.5 },
  disabled: { opacity: 0.6 },
});
