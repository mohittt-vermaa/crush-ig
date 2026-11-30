import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { apiFetch, type MyData } from "../../lib/api";
import {
  ErrorView,
  LoadingView,
  Toast,
  useToast,
} from "../../lib/components";
import { SITE_ORIGIN } from "../../lib/share";
import { usePalette } from "../../lib/theme-context";
import { validateLinkSlug } from "../../lib/username";

/**
 * Username editor — the username IS your personal confession link
 * (/c/<username>). Availability is checked live against
 * GET /api/username-available (same validation as the save), and the
 * warning is real: saving a new username retires the old link at once.
 */
export default function UsernameSettings() {
  const palette = usePalette();
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();

  const myQuery = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });
  const currentSlug = myQuery.data?.profile.linkSlug ?? "";

  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? currentSlug;
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim().toLowerCase()), 400);
    return () => clearTimeout(t);
  }, [value]);

  const validation = validateLinkSlug(value);
  const changed = validation.ok && validation.slug !== currentSlug;

  const availability = useQuery({
    queryKey: ["username-available", debounced],
    queryFn: () =>
      apiFetch<{ available: boolean; reason?: string; current?: boolean }>(
        `/api/username-available?slug=${encodeURIComponent(debounced)}`,
      ),
    enabled: changed && debounced === value.trim().toLowerCase(),
    staleTime: 10_000,
  });

  const save = useMutation({
    mutationFn: (linkSlug: string) =>
      apiFetch<{ profile: MyData["profile"] }>("/api/my", {
        method: "PATCH",
        body: JSON.stringify({ linkSlug }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my"] });
      showToast("Username saved — your link has moved.");
      router.back();
    },
    onError: (e) => showToast((e as Error).message),
  });

  if (myQuery.isPending) return <LoadingView label="Loading username…" />;
  if (myQuery.isError || !myQuery.data) {
    return (
      <ErrorView
        message={
          myQuery.error
            ? (myQuery.error as Error).message
            : "Could not load your username."
        }
        onRetry={() => myQuery.refetch()}
      />
    );
  }

  const available = changed && availability.data?.available === true;
  const checking =
    changed && (availability.isPending || availability.isFetching);
  const statusText = !changed
    ? validation.ok
      ? "This is your current username."
      : validation.message
    : checking
      ? "Checking availability…"
      : availability.data
        ? availability.data.available
          ? "Available ✓"
          : (availability.data.reason ?? "Not available.")
        : availability.isError
          ? "Couldn't check — you can still try saving."
          : "";
  const statusColor =
    available || !changed
      ? palette.muted
      : availability.data && !availability.data.available
        ? palette.error
        : palette.muted;

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.label, { color: palette.muted }]}>
          Your confession link
        </Text>
        <View
          style={[
            styles.inputRow,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Text style={{ color: palette.muted, fontSize: 15 }}>
            {SITE_ORIGIN.replace("https://", "")}/c/
          </Text>
          <TextInput
            style={[styles.input, { color: palette.text }]}
            value={value}
            onChangeText={(t) => setDraft(t.toLowerCase())}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            maxLength={30}
            placeholder="your-username"
            placeholderTextColor={palette.muted}
            accessibilityLabel="Username"
          />
        </View>
        <Text style={[styles.status, { color: statusColor }]}>
          {statusText}
        </Text>
        <Text style={[styles.hint, { color: palette.muted }]}>
          3–30 characters: lowercase letters, numbers, dots, underscores and
          hyphens.
        </Text>

        <View
          style={[
            styles.warning,
            { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.warningTitle, { color: palette.text }]}>
            ⚠️ Your old link will stop working
          </Text>
          <Text style={[styles.warningText, { color: palette.muted }]}>
            The moment you save, {SITE_ORIGIN}/c/{currentSlug} stops working
            and only the new link works. Update it anywhere you shared it
            (WhatsApp, Instagram bio, QR prints).
          </Text>
        </View>

        <Pressable
          style={[
            styles.saveBtn,
            { backgroundColor: palette.primary },
            (!available || checking || save.isPending) && styles.disabled,
          ]}
          disabled={!available || checking || save.isPending}
          onPress={() => validation.ok && save.mutate(validation.slug)}
        >
          <Text style={styles.saveBtnText}>
            {save.isPending ? "Saving…" : "Save username"}
          </Text>
        </Pressable>
      </ScrollView>
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  label: {
    fontSize: 12.5,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginTop: 6,
  },
  inputRow: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 4,
    flexDirection: "row",
    alignItems: "center",
  },
  input: { flex: 1, fontSize: 15, paddingVertical: 10 },
  status: { fontSize: 13.5, fontWeight: "600" },
  hint: { fontSize: 12.5, lineHeight: 17 },
  warning: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 6,
    marginTop: 8,
  },
  warningTitle: { fontSize: 14.5, fontWeight: "800" },
  warningText: { fontSize: 13, lineHeight: 19 },
  saveBtn: {
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 10,
  },
  saveBtnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  disabled: { opacity: 0.45 },
});
