import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  Image,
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
  type ClaimView,
  type FeedPost,
  type HighlightView,
  type MyData,
  type StoryItem,
} from "../../lib/api";
import { signOut } from "../../lib/auth-client";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  Glyph,
  GradientRing,
  GradientView,
  GridSkeleton,
  PostTile,
  ProfileSkeleton,
  Toast,
  useToast,
} from "../../lib/components";
import { pickMediaFromLibrary, uploadMedia } from "../../lib/media";
import { safetyProblem } from "../../lib/safety";
import { copyLinkToClipboard, SITE_ORIGIN } from "../../lib/share";
import { storyGradientPair, theme } from "../../lib/theme";
import { usePalette } from "../../lib/theme-context";

export default function Profile() {
  const queryClient = useQueryClient();
  const palette = usePalette();
  const { toast, showToast } = useToast();
  const [segment, setSegment] = useState<"posts" | "saved">("posts");
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState("");
  const [bioError, setBioError] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [changingPhoto, setChangingPhoto] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [highlightTitle, setHighlightTitle] = useState("");
  const [pickedStories, setPickedStories] = useState<string[]>([]);
  const [highlightError, setHighlightError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });
  const inboxQuery = useQuery({
    queryKey: ["inbox"],
    queryFn: () =>
      apiFetch<{ confessions: unknown[]; unreadCount: number }>("/api/inbox"),
  });

  const toggleLink = useMutation({
    mutationFn: (linkEnabled: boolean) =>
      apiFetch("/api/my", {
        method: "PATCH",
        body: JSON.stringify({ linkEnabled }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my"] }),
    onError: (e) => showToast((e as Error).message),
  });
  const savedQuery = useQuery({
    queryKey: ["saved"],
    queryFn: () => apiFetch<{ posts: FeedPost[] }>("/api/saved"),
    enabled: segment === "saved",
  });
  const highlightsQuery = useQuery({
    queryKey: ["highlights"],
    queryFn: () =>
      apiFetch<{ highlights: HighlightView[] }>("/api/highlights"),
  });
  const myStoriesQuery = useQuery({
    queryKey: ["my-stories"],
    queryFn: () =>
      apiFetch<{ stories: (StoryItem & { expired: boolean })[] }>(
        "/api/highlights/my-stories",
      ),
    enabled: pickerOpen,
  });
  const createHighlight = useMutation({
    mutationFn: () =>
      apiFetch("/api/highlights", {
        method: "POST",
        body: JSON.stringify({
          title: highlightTitle.trim(),
          storyIds: pickedStories,
        }),
      }),
    onSuccess: () => {
      setPickerOpen(false);
      setHighlightTitle("");
      setPickedStories([]);
      setHighlightError(null);
      queryClient.invalidateQueries({ queryKey: ["highlights"] });
      showToast("Highlight created.");
    },
    onError: (e) => setHighlightError((e as Error).message),
  });

  function onCreateHighlight() {
    if (highlightTitle.trim().length < 1)
      return setHighlightError("Give the highlight a title.");
    const problem = safetyProblem(highlightTitle);
    if (problem) return setHighlightError(problem);
    if (pickedStories.length < 1)
      return setHighlightError("Pick at least one story.");
    createHighlight.mutate();
  }

  const saveAvatar = useMutation({
    mutationFn: (avatarUrl: string | null) =>
      apiFetch("/api/my", {
        method: "PATCH",
        body: JSON.stringify({ avatarUrl }),
      }),
    onSuccess: (_data, avatarUrl) => {
      queryClient.invalidateQueries({ queryKey: ["my"] });
      showToast(
        avatarUrl ? "Profile photo updated." : "Profile photo removed.",
      );
    },
    onError: (e) => showToast((e as Error).message),
  });

  async function onChangePhoto() {
    if (changingPhoto || saveAvatar.isPending) return;
    try {
      setChangingPhoto(true);
      const picked = await pickMediaFromLibrary({ imagesOnly: true });
      if (!picked) return;
      const { mediaUrl } = await uploadMedia(picked);
      saveAvatar.mutate(mediaUrl);
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setChangingPhoto(false);
    }
  }

  const saveBio = useMutation({
    mutationFn: (bio: string | null) =>
      apiFetch<{ profile: { alias: string; bio: string | null } }>("/api/my", {
        method: "PATCH",
        body: JSON.stringify({ bio }),
      }),
    // Optimistic: the new bio shows on the profile the moment you tap Save.
    onMutate: async (bio) => {
      await queryClient.cancelQueries({ queryKey: ["my"] });
      const previous = queryClient.getQueryData<MyData>(["my"]);
      queryClient.setQueryData<MyData>(["my"], (old) =>
        old ? { ...old, profile: { ...old.profile, bio } } : old,
      );
      return { previous };
    },
    onSuccess: (data) => {
      setEditingBio(false);
      setBioError(null);
      // Trust the server's saved value, then refetch to be fully in sync.
      queryClient.setQueryData<MyData>(["my"], (old) =>
        old ? { ...old, profile: { ...old.profile, bio: data.profile.bio } } : old,
      );
      queryClient.invalidateQueries({ queryKey: ["my"] });
    },
    onError: (e, _bio, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["my"], context.previous);
      }
      setBioError((e as Error).message);
    },
  });

  function onSaveBio() {
    const value = bioDraft.trim();
    if (value) {
      const problem = safetyProblem(value);
      if (problem) return setBioError(problem);
    }
    saveBio.mutate(value ? value : null);
  }

  const respond = useMutation({
    mutationFn: (args: { claimId: string; status: "accepted" | "declined" }) =>
      apiFetch(`/api/claims/${args.claimId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: args.status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my"] });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  if (query.isPending) return <ProfileSkeleton />;
  if (query.isError)
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );

  const { profile, stats, myPosts, myClaims } = query.data;
  const gridPosts = segment === "posts" ? myPosts : (savedQuery.data?.posts ?? []);
  const myLink = `${SITE_ORIGIN}/c/${profile.linkSlug}`;
  const unreadCount = inboxQuery.data?.unreadCount ?? 0;

  async function onSignOut() {
    await signOut();
    router.replace("/auth/sign-in");
  }

  async function onCopyLink() {
    const outcome = await copyLinkToClipboard(myLink);
    if (outcome.status === "copied") showToast("Your confession link copied.");
    else if (outcome.status === "error") showToast(outcome.message);
  }

  async function onShareLink() {
    if (Platform.OS === "web") {
      await onCopyLink();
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

  return (
    <>
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: 32 }}>
      {/* Top bar: settings entry */}
      <View style={styles.topBar}>
        <Text style={styles.topBarTitle}>Profile</Text>
        <Pressable
          hitSlop={8}
          onPress={() => router.push("/settings")}
          accessibilityLabel="Open settings"
        >
          <Glyph name="dots" size={22} color={palette.text} />
        </Pressable>
      </View>

      {/* IG-style header */}
      <View style={styles.header}>
        <Pressable
          onPress={onChangePhoto}
          disabled={changingPhoto || saveAvatar.isPending}
          accessibilityLabel="Change profile picture"
        >
          <GradientRing size={76}>
            <AliasAvatar alias={profile.alias} imageUrl={profile.avatarUrl} size={76} />
          </GradientRing>
        </Pressable>
        <View style={styles.statsRow}>
          <Stat value={stats.posts} label="Posts" />
          <Stat
            value={stats.followers}
            label="Followers"
            onPress={() =>
              router.push(
                `/connections/${encodeURIComponent(profile.alias)}?tab=followers`,
              )
            }
          />
          <Stat
            value={stats.following}
            label="Following"
            onPress={() =>
              router.push(
                `/connections/${encodeURIComponent(profile.alias)}?tab=following`,
              )
            }
          />
        </View>
      </View>
      <Text style={styles.alias}>{profile.alias}</Text>
      <Text style={styles.subNote}>
        Your anonymous alias — the only identity anyone here ever sees.
      </Text>
      <View style={styles.photoActions}>
        <Pressable
          hitSlop={6}
          onPress={onChangePhoto}
          disabled={changingPhoto || saveAvatar.isPending}
        >
          <Text style={styles.editBio}>
            {changingPhoto || saveAvatar.isPending
              ? "Uploading photo…"
              : profile.avatarUrl
                ? "Change profile photo"
                : "Add a profile photo"}
          </Text>
        </Pressable>
        {profile.avatarUrl && !changingPhoto && !saveAvatar.isPending && (
          <Pressable hitSlop={6} onPress={() => saveAvatar.mutate(null)}>
            <Text style={styles.removePhoto}>Remove</Text>
          </Pressable>
        )}
      </View>
      <Text style={styles.photoNote}>
        Only use your own photo or one you have permission to share.
      </Text>

      {/* Bio (about yourself only, safety-screened) */}
      {editingBio ? (
        <View style={styles.bioEditor}>
          <TextInput
            style={styles.bioInput}
            placeholder="A line about yourself…"
            placeholderTextColor={theme.muted}
            value={bioDraft}
            onChangeText={setBioDraft}
            maxLength={150}
            multiline
            autoFocus
          />
          <Text style={styles.bioCounter}>{bioDraft.length}/150</Text>
          {bioError && <Text style={styles.errorInline}>{bioError}</Text>}
          <View style={styles.rowBtns}>
            <Pressable
              style={[styles.acceptBtn, saveBio.isPending && styles.disabled]}
              onPress={onSaveBio}
              disabled={saveBio.isPending}
            >
              <Text style={styles.btnText}>
                {saveBio.isPending ? "Saving…" : "Save bio"}
              </Text>
            </Pressable>
            <Pressable
              style={styles.declineBtn}
              onPress={() => {
                setEditingBio(false);
                setBioError(null);
              }}
            >
              <Text style={styles.declineText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.bioBlock}>
          {profile.bio ? (
            <Text style={styles.bioText}>{profile.bio}</Text>
          ) : (
            <Text style={styles.bioEmpty}>No bio yet.</Text>
          )}
          <Pressable
            hitSlop={6}
            onPress={() => {
              setBioDraft(profile.bio ?? "");
              setBioError(null);
              setEditingBio(true);
            }}
          >
            <Text style={styles.editBio}>Edit bio</Text>
          </Pressable>
        </View>
      )}

      {/* My confession link */}
      <View
        style={[
          styles.linkCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <View style={styles.linkCardTop}>
          <Text style={[styles.linkCardTitle, { color: palette.text }]}>
            My confession link
          </Text>
          <Switch
            value={profile.linkEnabled}
            onValueChange={(v) => toggleLink.mutate(v)}
            trackColor={{ true: palette.primary, false: palette.border }}
          />
        </View>
        <Text style={[styles.linkUrl, { color: palette.muted }]} numberOfLines={1}>
          {myLink}
        </Text>
        <Text style={[styles.linkHint, { color: palette.muted }]}>
          {profile.linkEnabled
            ? "Anyone with this link can send you an anonymous confession."
            : "Your link is off — it behaves as if it doesn't exist."}
        </Text>
        <View style={styles.linkBtns}>
          <Pressable
            style={[styles.linkBtn, { backgroundColor: palette.primary }]}
            onPress={onCopyLink}
          >
            <Text style={styles.linkBtnText}>Copy</Text>
          </Pressable>
          <Pressable
            style={[
              styles.linkBtnOutline,
              { borderColor: palette.border },
            ]}
            onPress={onShareLink}
          >
            <Text style={{ color: palette.text, fontWeight: "700", fontSize: 13 }}>
              Share
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.linkBtnOutline,
              { borderColor: palette.border },
            ]}
            onPress={() => setShowQr((s) => !s)}
          >
            <Text style={{ color: palette.text, fontWeight: "700", fontSize: 13 }}>
              {showQr ? "Hide QR" : "QR code"}
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.linkBtnOutline,
              { borderColor: palette.border },
            ]}
            onPress={() => router.push("/settings/username")}
          >
            <Text style={{ color: palette.text, fontWeight: "700", fontSize: 13 }}>
              Username
            </Text>
          </Pressable>
        </View>
        {showQr && (
          <View style={styles.qrCenter}>
            <View style={styles.qrBox}>
              <QRCode value={myLink} size={170} color="#000000" backgroundColor="#FFFFFF" />
            </View>
          </View>
        )}
        <Pressable
          style={[
            styles.inboxBtn,
            { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
          ]}
          onPress={() => router.push("/inbox")}
        >
          <Text style={{ color: palette.text, fontWeight: "700", fontSize: 14 }}>
            📥 Inbox
          </Text>
          {unreadCount > 0 && (
            <View style={[styles.badge, { backgroundColor: palette.primary }]}>
              <Text style={styles.badgeText}>{unreadCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      {/* Story highlights */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.highlightsRow}
      >
        <Pressable
          style={styles.highlightItem}
          onPress={() => {
            setHighlightError(null);
            setPickerOpen(true);
          }}
        >
          <View style={styles.highlightNewCircle}>
            <Text style={styles.highlightNewPlus}>+</Text>
          </View>
          <Text style={styles.highlightLabel} numberOfLines={1}>
            New
          </Text>
        </Pressable>
        {(highlightsQuery.data?.highlights ?? []).map((h) => (
          <Pressable
            key={h.id}
            style={styles.highlightItem}
            onPress={() => router.push(`/highlight/${h.id}`)}
          >
            {h.coverMediaUrl ? (
              <Image
                source={{ uri: h.coverMediaUrl }}
                style={styles.highlightCover}
              />
            ) : (
              <GradientView
                colors={storyGradientPair(h.coverGradientKey)}
                style={styles.highlightCover}
              >
                <Text style={styles.highlightCoverLetter}>
                  {h.title.charAt(0).toUpperCase()}
                </Text>
              </GradientView>
            )}
            <Text style={styles.highlightLabel} numberOfLines={1}>
              {h.title}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Segmented Posts | Saved */}
      <View style={styles.segmentRow}>
        {(["posts", "saved"] as const).map((s) => (
          <Pressable
            key={s}
            style={[styles.segment, segment === s && styles.segmentActive]}
            onPress={() => setSegment(s)}
          >
            <Text
              style={[
                styles.segmentText,
                segment === s && styles.segmentTextActive,
              ]}
            >
              {s === "posts" ? "Posts" : "Saved"}
            </Text>
          </Pressable>
        ))}
      </View>

      {segment === "saved" && savedQuery.isPending ? (
        <GridSkeleton count={6} />
      ) : gridPosts.length === 0 ? (
        segment === "saved" ? (
          <EmptyState
            glyph="bookmark"
            title="Nothing saved yet"
            body="Tap the bookmark on any confession to save it here."
            actionLabel="Explore confessions"
            onAction={() => router.push("/(tabs)/explore")}
          />
        ) : (
          <Text style={styles.empty}>
            You haven&apos;t posted a confession yet — tap + to confess.
          </Text>
        )
      ) : (
        <View style={styles.grid}>
          {gridPosts.map((p) => (
            <View key={p.id} style={styles.gridCell}>
              <PostTile post={p} onPress={() => router.push(`/post/${p.id}`)} />
            </View>
          ))}
        </View>
      )}

      {/* Claims on my posts (from the old Mine tab) */}
      <Text style={styles.heading}>Claims on your confessions</Text>
      {myPosts.every((p) => p.claims.length === 0) ? (
        <Text style={styles.empty}>No claims yet — hang tight.</Text>
      ) : (
        myPosts.map((post) =>
          post.claims.map((claim) => (
            <ClaimRow
              key={claim.id}
              claim={claim}
              targetLabel={post.targetLabel}
              busy={respond.isPending}
              onRespond={(status) =>
                respond.mutate({ claimId: claim.id, status })
              }
            />
          )),
        )
      )}

      {/* Claims I made */}
      <Text style={styles.heading}>Claims you made</Text>
      {myClaims.length === 0 ? (
        <Text style={styles.empty}>
          You haven&apos;t claimed a confession yet. See one that might be about
          you? Open it and tap “This might be me”.
        </Text>
      ) : (
        myClaims.map((claim) => (
          <View key={claim.id} style={styles.claimRow}>
            <Text style={styles.claimTitle}>For: {claim.targetLabel}</Text>
            <Text style={styles.claimNote}>“{claim.note}”</Text>
            <Text style={styles.claimStatus}>Status: {claim.status}</Text>
            {claim.status === "accepted" && (
              <Pressable onPress={() => router.push(`/chat/${claim.id}`)}>
                <Text style={styles.openChat}>Open chat →</Text>
              </Pressable>
            )}
          </View>
        ))
      )}
      {respond.isError && (
        <Text style={styles.error}>{(respond.error as Error).message}</Text>
      )}

      <View style={styles.card}>
        <Text style={styles.label}>Safety guidelines</Text>
        <Text style={styles.bullet}>• Confessions are about your own feelings — describe someone vaguely (“the guy in my 9am lecture”), never by name, address, or location.</Text>
        <Text style={styles.bullet}>• Never share phone numbers, emails, social handles, or links — the app blocks them automatically.</Text>
        <Text style={styles.bullet}>• Only claim a post if you think it&apos;s about YOU. You can only speak for yourself.</Text>
        <Text style={styles.bullet}>• Chat stays anonymous. Revealing who you are is your choice, in your own words, only when you feel safe.</Text>
        <Text style={styles.bullet}>• Use Report and Block whenever something feels off.</Text>
      </View>

      <Pressable style={styles.signOut} onPress={onSignOut}>
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
    </ScrollView>

    {/* New-highlight story picker (my stories, incl. expired ones) */}
    <Modal
      visible={pickerOpen}
      transparent
      animationType="fade"
      onRequestClose={() => setPickerOpen(false)}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>New highlight</Text>
          <TextInput
            style={styles.highlightInput}
            placeholder="Highlight title…"
            placeholderTextColor={theme.muted}
            value={highlightTitle}
            onChangeText={setHighlightTitle}
            maxLength={60}
          />
          <Text style={styles.modalHint}>
            Pick stories — expired ones stay viewable in the highlight.
          </Text>
          <ScrollView style={{ maxHeight: 260 }}>
            {(myStoriesQuery.data?.stories ?? []).length === 0 ? (
              <Text style={styles.modalHint}>
                {myStoriesQuery.isPending
                  ? "Loading your stories…"
                  : "You haven't posted any stories yet."}
              </Text>
            ) : (
              (myStoriesQuery.data?.stories ?? []).map((s) => {
                const picked = pickedStories.includes(s.id);
                return (
                  <Pressable
                    key={s.id}
                    style={styles.pickerRow}
                    onPress={() =>
                      setPickedStories((prev) =>
                        picked
                          ? prev.filter((x) => x !== s.id)
                          : [...prev, s.id],
                      )
                    }
                  >
                    {s.mediaUrl ? (
                      <Image
                        source={{ uri: s.mediaUrl }}
                        style={styles.pickerThumb}
                      />
                    ) : (
                      <GradientView
                        colors={storyGradientPair(s.gradientKey)}
                        style={styles.pickerThumb}
                      />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickerText} numberOfLines={1}>
                        {s.text || "(photo story)"}
                      </Text>
                      <Text style={styles.pickerSub}>
                        {new Date(s.createdAt).toLocaleDateString()}
                        {s.expired ? " · expired" : " · live"}
                        {s.audience === "close_friends"
                          ? " · close friends"
                          : ""}
                      </Text>
                    </View>
                    <View
                      style={[styles.check, picked && styles.checkOn]}
                    >
                      <Text style={styles.checkText}>
                        {picked ? "✓" : ""}
                      </Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
          {highlightError && (
            <Text style={styles.errorInline}>{highlightError}</Text>
          )}
          <View style={styles.rowBtns}>
            <Pressable
              style={[styles.declineBtn, { flex: 1, alignItems: "center" }]}
              onPress={() => setPickerOpen(false)}
            >
              <Text style={styles.declineText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[
                styles.acceptBtn,
                { flex: 1, alignItems: "center" },
                createHighlight.isPending && styles.disabled,
              ]}
              disabled={createHighlight.isPending}
              onPress={onCreateHighlight}
            >
              <Text style={styles.btnText}>
                {createHighlight.isPending ? "Creating…" : "Create highlight"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
    <Toast toast={toast} />
    </>
  );
}

function Stat({
  value,
  label,
  onPress,
}: {
  value: number;
  label: string;
  onPress?: () => void;
}) {
  const inner = (
    <>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </>
  );
  if (!onPress) return <View style={styles.stat}>{inner}</View>;
  return (
    <Pressable style={styles.stat} onPress={onPress} hitSlop={6}>
      {inner}
    </Pressable>
  );
}

function ClaimRow({
  claim,
  targetLabel,
  busy,
  onRespond,
}: {
  claim: ClaimView;
  targetLabel: string;
  busy: boolean;
  onRespond: (status: "accepted" | "declined") => void;
}) {
  return (
    <View style={styles.claimRow}>
      <Text style={styles.claimTitle}>
        {claim.claimantAlias} · re: {targetLabel}
      </Text>
      <Text style={styles.claimNote}>“{claim.note}”</Text>
      {claim.status === "pending" ? (
        <View style={styles.rowBtns}>
          <Pressable
            style={[styles.acceptBtn, busy && styles.disabled]}
            disabled={busy}
            onPress={() => onRespond("accepted")}
          >
            <Text style={styles.btnText}>Accept & chat</Text>
          </Pressable>
          <Pressable
            style={[styles.declineBtn, busy && styles.disabled]}
            disabled={busy}
            onPress={() => onRespond("declined")}
          >
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.claimStatus}>Status: {claim.status}</Text>
      )}
      {claim.status === "accepted" && (
        <Pressable onPress={() => router.push(`/chat/${claim.id}`)}>
          <Text style={styles.openChat}>Open chat →</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  topBarTitle: { color: theme.text, fontSize: 16, fontWeight: "800" },
  linkCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginHorizontal: 16,
    marginTop: 16,
    gap: 8,
  },
  linkCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  linkCardTitle: { fontSize: 15, fontWeight: "800" },
  linkUrl: { fontSize: 12.5 },
  linkHint: { fontSize: 12.5, lineHeight: 17 },
  linkBtns: { flexDirection: "row", gap: 8, marginTop: 2 },
  linkBtn: {
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 9,
    alignItems: "center",
  },
  linkBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  linkBtnOutline: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 9,
    alignItems: "center",
  },
  qrCenter: { alignItems: "center", paddingTop: 4 },
  qrBox: { backgroundColor: "#FFFFFF", padding: 10, borderRadius: 12 },
  inboxBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  badgeText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 18,
    gap: 24,
  },
  statsRow: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  stat: { alignItems: "center" },
  statValue: { color: theme.text, fontSize: 19, fontWeight: "800" },
  statLabel: { color: theme.muted, fontSize: 12 },
  alias: {
    color: theme.text,
    fontSize: 17,
    fontWeight: "800",
    marginHorizontal: 20,
    marginTop: 12,
  },
  subNote: { color: theme.muted, fontSize: 13, marginHorizontal: 20, marginTop: 2 },
  photoActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginHorizontal: 20,
    marginTop: 6,
  },
  removePhoto: { color: theme.error, fontWeight: "700", fontSize: 13 },
  photoNote: { color: theme.muted, fontSize: 12, marginHorizontal: 20, marginTop: 2 },
  bioBlock: { marginHorizontal: 20, marginTop: 8, gap: 2 },
  bioText: { color: theme.text, fontSize: 14, lineHeight: 20 },
  bioEmpty: { color: theme.muted, fontSize: 14 },
  editBio: { color: theme.primaryDark, fontWeight: "700", fontSize: 13, marginTop: 2 },
  bioEditor: { marginHorizontal: 20, marginTop: 10, gap: 6 },
  bioInput: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: theme.text,
    minHeight: 56,
    textAlignVertical: "top",
  },
  bioCounter: { color: theme.muted, fontSize: 11, textAlign: "right" },
  errorInline: { color: theme.error, fontSize: 13 },
  highlightsRow: {
    paddingHorizontal: 16,
    paddingTop: 18,
    gap: 16,
  },
  highlightItem: { alignItems: "center", gap: 5, width: 68 },
  highlightCover: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  highlightCoverLetter: { color: "#fff", fontWeight: "800", fontSize: 20 },
  highlightNewCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
  },
  highlightNewPlus: { color: theme.text, fontSize: 26, fontWeight: "300" },
  highlightLabel: { color: theme.text, fontSize: 11.5, maxWidth: 68 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 18,
    padding: 20,
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: theme.text },
  modalHint: { fontSize: 12.5, color: theme.muted, lineHeight: 17 },
  highlightInput: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: theme.text,
  },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 7,
  },
  pickerThumb: {
    width: 42,
    height: 42,
    borderRadius: 10,
    overflow: "hidden",
  },
  pickerText: { color: theme.text, fontSize: 14, fontWeight: "600" },
  pickerSub: { color: theme.muted, fontSize: 12 },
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
  segmentRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 18,
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderColor: theme.border,
    borderWidth: 1,
    padding: 3,
  },
  segment: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 9 },
  segmentActive: { backgroundColor: theme.surfaceAlt },
  segmentText: { color: theme.muted, fontWeight: "700", fontSize: 13 },
  segmentTextActive: { color: theme.text },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 10 },
  gridCell: { width: "33.333%" },
  heading: {
    fontSize: 16,
    fontWeight: "800",
    color: theme.text,
    marginHorizontal: 16,
    marginTop: 24,
  },
  empty: { color: theme.muted, marginHorizontal: 16, marginTop: 8, lineHeight: 20 },
  card: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    marginHorizontal: 16,
    marginTop: 24,
  },
  label: { fontSize: 13, color: theme.muted, textTransform: "uppercase", letterSpacing: 0.5 },
  bullet: { color: theme.text, lineHeight: 21, fontSize: 13 },
  claimRow: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 16,
    marginTop: 8,
    gap: 4,
  },
  claimTitle: { fontWeight: "700", color: theme.text, fontSize: 14 },
  claimNote: { color: theme.text, fontSize: 13, fontStyle: "italic" },
  claimStatus: { color: theme.muted, fontSize: 12, textTransform: "capitalize" },
  rowBtns: { flexDirection: "row", gap: 8, marginTop: 4 },
  acceptBtn: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  declineBtn: {
    borderColor: theme.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  declineText: { color: theme.primaryDark, fontWeight: "700", fontSize: 13 },
  openChat: { color: theme.primaryDark, fontWeight: "700", marginTop: 2 },
  disabled: { opacity: 0.5 },
  error: { color: theme.error, marginHorizontal: 16, marginTop: 12 },
  signOut: {
    borderColor: theme.error,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 20,
  },
  signOutText: { color: theme.error, fontWeight: "700" },
});
