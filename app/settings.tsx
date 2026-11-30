import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import {
  apiFetch,
  type MyData,
  type NotificationPrefs,
} from "../lib/api";
import { signOut } from "../lib/auth-client";
import {
  ErrorView,
  GradientView,
  LoadingView,
  Toast,
  useToast,
} from "../lib/components";
import { safetyProblem } from "../lib/safety";
import { copyLinkToClipboard, SITE_ORIGIN } from "../lib/share";
import { accentKeys, accents } from "../lib/theme";
import { useTheme } from "../lib/theme-context";

/**
 * Settings — every row is wired to something real:
 * bio + link on/off + notification prefs persist via PATCH /api/my
 * (prefs gate the Activity feed server-side), blocked accounts come from
 * GET /api/blocks with working unblock, appearance changes the live theme,
 * and Delete account really deletes (DELETE /api/my, cascades).
 */

interface BlockRow {
  id: string;
  alias: string;
  createdAt: string;
}

export default function Settings() {
  const { palette, mode, accent, setMode, setAccent } = useTheme();
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();

  const myQuery = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });
  const blocksQuery = useQuery({
    queryKey: ["blocks"],
    queryFn: () => apiFetch<{ blocks: BlockRow[] }>("/api/blocks"),
  });

  const [showQr, setShowQr] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState("");
  const [bioError, setBioError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");

  const profile = myQuery.data?.profile;
  const myLink = profile ? `${SITE_ORIGIN}/c/${profile.linkSlug}` : null;

  const patchMy = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch<{ profile: MyData["profile"] }>("/api/my", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    // Optimistic: switches flip instantly; the server value replaces them
    // on settle, and an error rolls back via invalidation.
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: ["my"] });
      queryClient.setQueryData<MyData>(["my"], (old) =>
        old
          ? {
              ...old,
              profile: {
                ...old.profile,
                ...(typeof body.linkEnabled === "boolean"
                  ? { linkEnabled: body.linkEnabled }
                  : {}),
                ...(body.notificationPrefs
                  ? {
                      notificationPrefs:
                        body.notificationPrefs as NotificationPrefs,
                    }
                  : {}),
              },
            }
          : old,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["my"] }),
    onError: (e) => showToast((e as Error).message),
  });

  const unblock = useMutation({
    mutationFn: (blockId: string) =>
      apiFetch("/api/blocks", {
        method: "DELETE",
        body: JSON.stringify({ blockId }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["blocks"] });
      showToast("Unblocked.");
    },
    onError: (e) => showToast((e as Error).message),
  });

  const deleteAccount = useMutation({
    mutationFn: () => apiFetch("/api/my", { method: "DELETE" }),
    onSuccess: async () => {
      await signOut().catch(() => {});
      queryClient.clear();
      router.replace("/auth/sign-in");
    },
    onError: (e) => showToast((e as Error).message),
  });

  async function onCopy(text: string, label: string) {
    const outcome = await copyLinkToClipboard(text);
    if (outcome.status === "copied") showToast(`${label} copied.`);
    else if (outcome.status === "error") showToast(outcome.message);
  }

  async function onShareLink() {
    if (!myLink) return;
    if (Platform.OS === "web") {
      await onCopy(myLink, "Link");
      return;
    }
    try {
      await Share.share({
        message: `Send me an anonymous confession on Crush IG: ${myLink}`,
      });
    } catch {
      showToast("Couldn't open sharing.");
    }
  }

  function onTogglePref(key: keyof NotificationPrefs, value: boolean) {
    if (!profile) return;
    patchMy.mutate({
      notificationPrefs: { ...profile.notificationPrefs, [key]: value },
    });
  }

  function onSaveBio() {
    const value = bioDraft.trim();
    if (value) {
      const problem = safetyProblem(value);
      if (problem) return setBioError(problem);
    }
    patchMy.mutate(
      { bio: value ? value : null },
      {
        onSuccess: () => {
          setEditingBio(false);
          setBioError(null);
          showToast("Bio saved.");
        },
      },
    );
  }

  if (myQuery.isPending) return <LoadingView label="Loading settings…" />;
  if (myQuery.isError || !profile) {
    return (
      <ErrorView
        message={
          myQuery.error
            ? (myQuery.error as Error).message
            : "Could not load settings."
        }
        onRetry={() => myQuery.refetch()}
      />
    );
  }

  const rowStyle = [
    styles.row,
    { backgroundColor: palette.card, borderColor: palette.border },
  ];
  const sectionTitle = [styles.sectionTitle, { color: palette.muted }];
  const rowLabel = [styles.rowLabel, { color: palette.text }];
  const rowValue = [styles.rowValue, { color: palette.muted }];
  const linkText = [styles.actionText, { color: palette.primaryDark }];

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* ---------------- Account ---------------- */}
        <Text style={sectionTitle}>Account</Text>
        <View style={rowStyle}>
          <Text style={rowLabel}>Alias</Text>
          <Text style={rowValue}>{profile.alias}</Text>
        </View>
        <Pressable
          style={rowStyle}
          onPress={() => router.push("/settings/username")}
        >
          <Text style={rowLabel}>Username (your link)</Text>
          <Text style={rowValue}>/c/{profile.linkSlug}</Text>
          <Text style={linkText}>Edit</Text>
        </Pressable>
        {editingBio ? (
          <View style={[rowStyle, styles.column]}>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: palette.surfaceAlt,
                  borderColor: palette.border,
                  color: palette.text,
                },
              ]}
              value={bioDraft}
              onChangeText={setBioDraft}
              maxLength={150}
              multiline
              autoFocus
              placeholder="A line about yourself…"
              placeholderTextColor={palette.muted}
            />
            {bioError && (
              <Text style={{ color: palette.error, fontSize: 13 }}>
                {bioError}
              </Text>
            )}
            <View style={styles.btnRow}>
              <Pressable
                style={[
                  styles.smallBtn,
                  { backgroundColor: palette.primary },
                  patchMy.isPending && styles.disabled,
                ]}
                disabled={patchMy.isPending}
                onPress={onSaveBio}
              >
                <Text style={styles.smallBtnText}>Save bio</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.smallBtnOutline,
                  { borderColor: palette.border },
                ]}
                onPress={() => setEditingBio(false)}
              >
                <Text style={{ color: palette.text, fontWeight: "600" }}>
                  Cancel
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable
            style={rowStyle}
            onPress={() => {
              setBioDraft(profile.bio ?? "");
              setBioError(null);
              setEditingBio(true);
            }}
          >
            <Text style={rowLabel}>Edit bio</Text>
            <Text style={rowValue} numberOfLines={1}>
              {profile.bio ?? "No bio yet"}
            </Text>
            <Text style={linkText}>Edit</Text>
          </Pressable>
        )}

        {/* ---------------- Your link ---------------- */}
        <Text style={sectionTitle}>Your confession link</Text>
        <View style={rowStyle}>
          <View style={styles.flex}>
            <Text style={rowLabel}>Link is on</Text>
            <Text style={rowValue}>
              Anyone with the link can send you a confession
            </Text>
          </View>
          <Switch
            value={profile.linkEnabled}
            onValueChange={(v) => patchMy.mutate({ linkEnabled: v })}
            trackColor={{ true: palette.primary, false: palette.border }}
          />
        </View>
        <View style={rowStyle}>
          <Pressable onPress={() => onCopy(myLink ?? "", "Link")}>
            <Text style={linkText}>Copy link</Text>
          </Pressable>
          <Pressable onPress={() => setShowQr((s) => !s)}>
            <Text style={linkText}>{showQr ? "Hide QR" : "Show QR"}</Text>
          </Pressable>
          <Pressable onPress={onShareLink}>
            <Text style={linkText}>Share link</Text>
          </Pressable>
        </View>
        {showQr && myLink && (
          <View style={[rowStyle, styles.qrWrap]}>
            <View style={styles.qrBox}>
              <QRCode value={myLink} size={180} color="#000000" backgroundColor="#FFFFFF" />
            </View>
            <Text style={rowValue}>
              Anyone who scans this can send you a confession
            </Text>
          </View>
        )}

        {/* ---------------- Notifications ---------------- */}
        <Text style={sectionTitle}>Notifications</Text>
        <Text style={[styles.sectionNote, { color: palette.muted }]}>
          These control what appears in your Activity feed.
        </Text>
        {(
          [
            ["inbox", "New inbox confessions"],
            ["replies", "Replies to my confessions"],
            ["claims", "Claims & chats"],
          ] as [keyof NotificationPrefs, string][]
        ).map(([key, label]) => (
          <View key={key} style={rowStyle}>
            <Text style={[rowLabel, styles.flex]}>{label}</Text>
            <Switch
              value={profile.notificationPrefs[key]}
              onValueChange={(v) => onTogglePref(key, v)}
              trackColor={{ true: palette.primary, false: palette.border }}
            />
          </View>
        ))}

        {/* ---------------- Privacy ---------------- */}
        <Text style={sectionTitle}>Privacy</Text>
        <Pressable
          style={rowStyle}
          onPress={() => router.push("/settings/close-friends")}
        >
          <Text style={[rowLabel, styles.flex]}>Close friends</Text>
          <Text style={rowValue}>
            Only they see your close-friends stories
          </Text>
          <Text style={linkText}>Manage</Text>
        </Pressable>
        <Pressable
          style={rowStyle}
          onPress={() => setShowBlocked((s) => !s)}
        >
          <Text style={[rowLabel, styles.flex]}>Blocked accounts</Text>
          <Text style={rowValue}>
            {blocksQuery.data?.blocks.length ?? 0} blocked
          </Text>
          <Text style={linkText}>{showBlocked ? "Hide" : "View"}</Text>
        </Pressable>
        {showBlocked &&
          (blocksQuery.data?.blocks.length ? (
            blocksQuery.data.blocks.map((b) => (
              <View key={b.id} style={rowStyle}>
                <Text style={[rowLabel, styles.flex]}>{b.alias}</Text>
                <Pressable
                  onPress={() => unblock.mutate(b.id)}
                  disabled={unblock.isPending}
                >
                  <Text style={linkText}>Unblock</Text>
                </Pressable>
              </View>
            ))
          ) : (
            <View style={rowStyle}>
              <Text style={rowValue}>You haven&apos;t blocked anyone.</Text>
            </View>
          ))}
        <View style={rowStyle}>
          <Text style={[rowValue, styles.noteText]}>
            Your link shows only your alias and bio — never your name, email
            or location. Turning the link off makes it behave as if it
            doesn&apos;t exist.
          </Text>
        </View>

        {/* ---------------- Appearance ---------------- */}
        <Text style={sectionTitle}>Appearance</Text>
        <View style={rowStyle}>
          <Text style={[rowLabel, styles.flex]}>Theme</Text>
          <View style={styles.segment}>
            {(["dark", "light"] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setMode(m)}
                style={[
                  styles.segmentBtn,
                  {
                    backgroundColor:
                      mode === m ? palette.primary : palette.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={{
                    color: mode === m ? "#fff" : palette.text,
                    fontWeight: "700",
                    fontSize: 13,
                    textTransform: "capitalize",
                  }}
                >
                  {m}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={[rowStyle, styles.column]}>
          <Text style={rowLabel}>Accent</Text>
          <View style={styles.swatchRow}>
            {accentKeys.map((key) => (
              <Pressable
                key={key}
                onPress={() => setAccent(key)}
                style={styles.swatchWrap}
              >
                <GradientView
                  colors={accents[key].gradient}
                  style={[
                    styles.swatch,
                    accent === key && {
                      borderColor: palette.text,
                      borderWidth: 2.5,
                    },
                  ]}
                />
                <Text
                  style={{
                    color: accent === key ? palette.text : palette.muted,
                    fontSize: 11,
                    fontWeight: accent === key ? "700" : "500",
                  }}
                >
                  {accents[key].label}
                </Text>
              </Pressable>
            ))}
          </View>
          {/* Live preview */}
          <View
            style={[
              styles.preview,
              {
                backgroundColor: palette.surfaceAlt,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={{ color: palette.text, fontWeight: "700" }}>
              Preview
            </Text>
            <Text style={{ color: palette.muted, fontSize: 12.5 }}>
              Cards, text and buttons update across the app.
            </Text>
            <GradientView colors={palette.gradient} style={styles.previewBtn}>
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>
                Gradient button
              </Text>
            </GradientView>
          </View>
        </View>

        {/* ---------------- Moderation (admins only) ---------------- */}
        {myQuery.data?.isAdmin && (
          <>
            <Text style={sectionTitle}>Moderation</Text>
            <Pressable
              style={rowStyle}
              onPress={() => router.push("/admin")}
            >
              <Text style={[rowLabel, styles.flex]}>Reports</Text>
              <Text style={rowValue}>Review reported content</Text>
              <Text style={linkText}>Open</Text>
            </Pressable>
          </>
        )}

        {/* ---------------- About & support ---------------- */}
        <Text style={sectionTitle}>About & support</Text>
        <Pressable style={rowStyle} onPress={() => router.push("/legal/privacy")}>
          <Text style={[rowLabel, styles.flex]}>Privacy Policy</Text>
          <Text style={rowValue}>→</Text>
        </Pressable>
        <Pressable style={rowStyle} onPress={() => router.push("/legal/terms")}>
          <Text style={[rowLabel, styles.flex]}>Terms of Use</Text>
          <Text style={rowValue}>→</Text>
        </Pressable>
        <Pressable
          style={rowStyle}
          onPress={() => router.push("/settings/feedback")}
        >
          <Text style={[rowLabel, styles.flex]}>Feedback</Text>
          <Text style={rowValue}>→</Text>
        </Pressable>

        {/* ---------------- Session / danger ---------------- */}
        <Pressable
          style={[
            styles.logoutBtn,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
            },
          ]}
          onPress={async () => {
            await signOut().catch(() => {});
            router.replace("/auth/sign-in");
          }}
        >
          <Text style={{ color: palette.text, fontWeight: "700" }}>Log out</Text>
        </Pressable>
        <Pressable
          style={[styles.logoutBtn, { borderColor: palette.error, borderWidth: 1 }]}
          onPress={() => {
            setDeleteText("");
            setDeleteOpen(true);
          }}
        >
          <Text style={{ color: palette.error, fontWeight: "700" }}>
            Delete account
          </Text>
        </Pressable>
        <Text style={[styles.sectionNote, { color: palette.muted }]}>
          Deleting removes your profile, posts, chats and inbox permanently.
        </Text>
      </ScrollView>

      {/* Delete confirmation modal */}
      <Modal
        visible={deleteOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.error }]}>
              Delete your account?
            </Text>
            <Text style={[styles.modalText, { color: palette.muted }]}>
              This permanently deletes your alias, confessions, chats, inbox
              and personal link. It cannot be undone. Type DELETE to confirm.
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: palette.surfaceAlt,
                  borderColor: palette.border,
                  color: palette.text,
                },
              ]}
              value={deleteText}
              onChangeText={setDeleteText}
              placeholder="Type DELETE"
              placeholderTextColor={palette.muted}
              autoCapitalize="characters"
              autoCorrect={false}
            />
            <View style={styles.btnRow}>
              <Pressable
                style={[
                  styles.smallBtnOutline,
                  { borderColor: palette.border, flex: 1 },
                ]}
                onPress={() => setDeleteOpen(false)}
              >
                <Text style={{ color: palette.text, fontWeight: "600", textAlign: "center" }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.smallBtn,
                  {
                    backgroundColor: palette.error,
                    flex: 1,
                    alignItems: "center",
                  },
                  (deleteText !== "DELETE" || deleteAccount.isPending) &&
                    styles.disabled,
                ]}
                disabled={deleteText !== "DELETE" || deleteAccount.isPending}
                onPress={() => deleteAccount.mutate()}
              >
                <Text style={styles.smallBtnText}>
                  {deleteAccount.isPending ? "Deleting…" : "Delete forever"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 8, paddingBottom: 40 },
  sectionTitle: {
    fontSize: 12.5,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginTop: 18,
    marginBottom: 2,
  },
  sectionNote: { fontSize: 12.5, marginBottom: 2 },
  row: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  column: { flexDirection: "column", alignItems: "stretch" },
  flex: { flex: 1 },
  rowLabel: { fontSize: 14.5, fontWeight: "600" },
  rowValue: { fontSize: 13 },
  noteText: { lineHeight: 18 },
  actionText: { fontSize: 13.5, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    minHeight: 48,
    textAlignVertical: "top",
  },
  btnRow: { flexDirection: "row", gap: 10 },
  smallBtn: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
    alignItems: "center",
  },
  smallBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  smallBtnOutline: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
    alignItems: "center",
  },
  disabled: { opacity: 0.45 },
  qrWrap: { flexDirection: "column", alignItems: "center", gap: 8 },
  qrBox: {
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: 14,
  },
  segment: { flexDirection: "row", gap: 6 },
  segmentBtn: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  swatchRow: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  swatchWrap: { alignItems: "center", gap: 4 },
  swatch: { width: 40, height: 40, borderRadius: 20 },
  preview: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    marginTop: 4,
  },
  previewBtn: {
    borderRadius: 999,
    paddingVertical: 9,
    alignItems: "center",
    marginTop: 2,
  },
  logoutBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 14,
  },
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
    borderWidth: 1,
    borderRadius: 18,
    padding: 20,
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: "800" },
  modalText: { fontSize: 14, lineHeight: 20 },
});
