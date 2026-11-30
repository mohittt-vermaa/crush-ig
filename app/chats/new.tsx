import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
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
  GradientView,
  Toast,
  useToast,
} from "../../lib/components";
import { theme } from "../../lib/theme";

/**
 * New message — search people by alias, then either open a 1:1 message
 * request with one of them, or switch to group mode: pick 2–20 people,
 * give the group a title, and create it. (Group members must follow you
 * or already have an active chat with you — the API enforces it.)
 */
export default function NewMessage() {
  const { toast, showToast } = useToast();
  const [mode, setMode] = useState<"single" | "group">("single");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<ExploreAlias[]>([]);
  const [title, setTitle] = useState("");

  const search = useQuery({
    queryKey: ["explore", q],
    queryFn: () =>
      apiFetch<{ posts: FeedPost[]; aliases: ExploreAlias[] }>(
        `/api/explore?q=${encodeURIComponent(q)}`,
      ),
    enabled: q.trim().length >= 2,
  });
  const aliases = search.data?.aliases ?? [];

  const startSingle = useMutation({
    mutationFn: (alias: string) =>
      apiFetch<{ conversationId: string }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ alias }),
      }),
    onSuccess: (data) => router.replace(`/chat/dm/${data.conversationId}`),
    onError: (e) => showToast((e as Error).message),
  });

  const createGroup = useMutation({
    mutationFn: () =>
      apiFetch<{ conversationId: string }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          memberAliases: selected.map((s) => s.alias),
        }),
      }),
    onSuccess: (data) => router.replace(`/chat/dm/${data.conversationId}`),
    onError: (e) => showToast((e as Error).message),
  });

  function toggleSelect(a: ExploreAlias) {
    setSelected((prev) =>
      prev.some((s) => s.alias === a.alias)
        ? prev.filter((s) => s.alias !== a.alias)
        : prev.length >= 20
          ? prev
          : [...prev, a],
    );
  }

  function onCreateGroup() {
    if (title.trim().length < 1) {
      return showToast("Give the group a title first.");
    }
    if (selected.length < 2) {
      return showToast("Pick at least 2 people for a group.");
    }
    createGroup.mutate();
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
        {/* Mode toggle */}
        <View style={styles.segmentRow}>
          <Pressable
            style={[styles.segment, mode === "single" && styles.segmentActive]}
            onPress={() => setMode("single")}
          >
            <Text
              style={[
                styles.segmentText,
                mode === "single" && styles.segmentTextActive,
              ]}
            >
              New message
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segment, mode === "group" && styles.segmentActive]}
            onPress={() => setMode("group")}
          >
            <Text
              style={[
                styles.segmentText,
                mode === "group" && styles.segmentTextActive,
              ]}
            >
              Create group
            </Text>
          </Pressable>
        </View>

        {mode === "group" && (
          <>
            <TextInput
              style={styles.input}
              placeholder="Group title…"
              placeholderTextColor={theme.muted}
              value={title}
              onChangeText={setTitle}
              maxLength={80}
            />
            {selected.length > 0 && (
              <View style={styles.chips}>
                {selected.map((s) => (
                  <Pressable
                    key={s.alias}
                    style={styles.chip}
                    onPress={() => toggleSelect(s)}
                  >
                    <Text style={styles.chipText}>
                      {s.alias.split(" #")[0]} ✕
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            <Text style={styles.hint}>
              {selected.length}/20 picked — group members must follow you or
              already chat with you.
            </Text>
          </>
        )}

        <TextInput
          style={styles.input}
          placeholder="Search by alias…"
          placeholderTextColor={theme.muted}
          value={q}
          onChangeText={setQ}
          autoFocus
        />

        {q.trim().length >= 2 && search.isPending && (
          <Text style={styles.hint}>Searching…</Text>
        )}
        {q.trim().length >= 2 && !search.isPending && aliases.length === 0 && (
          <Text style={styles.hint}>No aliases match that search.</Text>
        )}

        {aliases.map((a) => {
          const isSelected = selected.some((s) => s.alias === a.alias);
          return (
            <Pressable
              key={a.alias}
              style={styles.row}
              onPress={() =>
                mode === "single"
                  ? !startSingle.isPending && startSingle.mutate(a.alias)
                  : toggleSelect(a)
              }
            >
              <AliasAvatar alias={a.alias} imageUrl={a.avatarUrl} size={46} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.alias}>{a.alias}</Text>
                <Text style={styles.sub}>
                  {a.followerCount} follower{a.followerCount === 1 ? "" : "s"}
                  {a.followedByMe ? " · you follow them" : ""}
                </Text>
              </View>
              {mode === "group" && (
                <View style={[styles.check, isSelected && styles.checkOn]}>
                  <Text style={styles.checkText}>{isSelected ? "✓" : ""}</Text>
                </View>
              )}
            </Pressable>
          );
        })}

        {mode === "group" && (
          <Pressable
            onPress={onCreateGroup}
            disabled={createGroup.isPending}
            style={createGroup.isPending && styles.disabled}
          >
            <GradientView colors={theme.gradient} style={styles.button}>
              <Text style={styles.buttonText}>
                {createGroup.isPending ? "Creating…" : "Create group"}
              </Text>
            </GradientView>
          </Pressable>
        )}
      </ScrollView>
      <Toast toast={toast} />
    </View>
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
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 9,
  },
  segmentActive: { backgroundColor: theme.surfaceAlt },
  segmentText: { color: theme.muted, fontWeight: "700", fontSize: 13 },
  segmentTextActive: { color: theme.text },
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
  hint: { color: theme.muted, fontSize: 12.5, lineHeight: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    backgroundColor: theme.surfaceAlt,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: { color: theme.text, fontSize: 12.5, fontWeight: "600" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  alias: { fontSize: 15, fontWeight: "700", color: theme.text },
  sub: { fontSize: 12.5, color: theme.muted },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: theme.primary, borderColor: theme.primary },
  checkText: { color: "#fff", fontWeight: "800", fontSize: 13 },
  button: {
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4,
  },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  disabled: { opacity: 0.6 },
});
