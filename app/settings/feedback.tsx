import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { apiFetch } from "../../lib/api";
import { GradientView } from "../../lib/components";
import { safetyProblem } from "../../lib/safety";
import { usePalette } from "../../lib/theme-context";

/** Feedback form → POST /api/feedback (stored in the feedback table). */

const CATEGORIES = [
  { key: "general", label: "General" },
  { key: "bug", label: "Bug report" },
  { key: "idea", label: "Idea" },
  { key: "safety", label: "Safety concern" },
  { key: "other", label: "Other" },
] as const;

type Category = (typeof CATEGORIES)[number]["key"];

export default function Feedback() {
  const palette = usePalette();
  const [category, setCategory] = useState<Category>("general");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = useMutation({
    mutationFn: () =>
      apiFetch("/api/feedback", {
        method: "POST",
        body: JSON.stringify({ category, body: body.trim() }),
      }),
    onSuccess: () => setSent(true),
    onError: (e) => setError((e as Error).message),
  });

  function onSubmit() {
    const text = body.trim();
    if (text.length < 3) return setError("Write a few words first.");
    const problem = safetyProblem(text);
    if (problem) return setError(problem);
    if (submit.isPending) return;
    setError(null);
    submit.mutate();
  }

  if (sent) {
    return (
      <View
        style={[
          styles.center,
          { backgroundColor: palette.bg },
        ]}
      >
        <Text style={[styles.doneTitle, { color: palette.text }]}>
          Thanks — feedback received
        </Text>
        <Text style={[styles.doneText, { color: palette.muted }]}>
          It&apos;s stored with your account and reviewed. You can keep using the
          app as normal.
        </Text>
      </View>
    );
  }

  const valid = body.trim().length >= 3;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.intro, { color: palette.muted }]}>
        Tell us what&apos;s working, what&apos;s broken, or what you&apos;d like to see.
        Feedback is tied to your account (not your alias) so we can follow
        up on safety issues.
      </Text>

      <View style={styles.chips}>
        {CATEGORIES.map((c) => (
          <Pressable
            key={c.key}
            onPress={() => setCategory(c.key)}
            style={[
              styles.chip,
              {
                backgroundColor:
                  category === c.key ? palette.primary : palette.chip,
                borderColor:
                  category === c.key ? palette.primary : palette.border,
              },
            ]}
          >
            <Text
              style={{
                color: category === c.key ? "#fff" : palette.text,
                fontWeight: category === c.key ? "700" : "500",
                fontSize: 13,
              }}
            >
              {c.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <TextInput
        style={[
          styles.input,
          {
            backgroundColor: palette.card,
            borderColor: palette.border,
            color: palette.text,
          },
        ]}
        placeholder="Your feedback…"
        placeholderTextColor={palette.muted}
        value={body}
        onChangeText={setBody}
        maxLength={1000}
        multiline
      />
      <Text style={[styles.counter, { color: palette.muted }]}>
        {body.length}/1000
      </Text>
      {error && (
        <Text style={{ color: palette.error, fontSize: 13 }}>{error}</Text>
      )}

      <Pressable
        onPress={onSubmit}
        disabled={!valid || submit.isPending}
        style={(!valid || submit.isPending) && styles.disabled}
      >
        <GradientView
          colors={valid ? palette.gradient : [palette.border, palette.border]}
          style={styles.btn}
        >
          <Text style={styles.btnText}>
            {submit.isPending ? "Sending…" : "Send feedback"}
          </Text>
        </GradientView>
      </Pressable>
      <Text style={[styles.note, { color: palette.muted }]}>
        Like all messages in Crush IG, feedback is screened — no contact
        details, please.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  intro: { fontSize: 13.5, lineHeight: 19 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    fontSize: 14.5,
    minHeight: 140,
    textAlignVertical: "top",
  },
  counter: { fontSize: 11.5, textAlign: "right", marginTop: -6 },
  btn: { borderRadius: 999, paddingVertical: 13, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 14.5 },
  disabled: { opacity: 0.55 },
  note: { fontSize: 12, lineHeight: 16, textAlign: "center" },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    gap: 8,
  },
  doneTitle: { fontSize: 18, fontWeight: "800", textAlign: "center" },
  doneText: { fontSize: 14, lineHeight: 20, textAlign: "center" },
});
