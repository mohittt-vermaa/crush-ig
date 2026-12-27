import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useVideoPlayer, VideoView } from "expo-video";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import {
  apiFetch,
  type ClaimView,
  type CommentView,
  type PostDetailPost,
} from "../../lib/api";
import {
  AliasAvatar,
  BookmarkGlyph,
  ConfirmDeleteModal,
  ErrorView,
  Glyph,
  GradientView,
  PostMediaImage,
  ShareActions,
  Skeleton,
  timeAgo,
  Toast,
  usePostToggles,
  useToast,
} from "../../lib/components";
import { safetyProblem } from "../../lib/safety";
import { theme } from "../../lib/theme";

interface Detail {
  post: PostDetailPost;
  claims: ClaimView[];
  myClaim: ClaimView | null;
}

/** Inline player for a video post on the detail screen (autoplays
 * muted + looping; native controls let the viewer unmute/scrub). */
function DetailVideo({
  uri,
  width,
  bleed,
}: {
  uri: string;
  width: number;
  bleed: number;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={{
        width,
        height: (width * 5) / 4,
        marginHorizontal: -bleed,
        backgroundColor: "#000",
      }}
      contentFit="cover"
      nativeControls
    />
  );
}

export default function PostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({
    queryKey: ["post", id],
    queryFn: () => apiFetch<Detail>(`/api/posts/${id}`),
  });

  // Render the screen's layout immediately as a skeleton — swapping the
  // whole screen for a centered loading view read as a dead black page.
  if (query.isPending) return <PostDetailSkeleton />;
  if (query.isError)
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );

  const { post, claims, myClaim } = query.data;
  return (
    <PostDetailBody post={post} claims={claims} myClaim={myClaim} id={id} />
  );
}

/** Layout chrome shown while the confession loads (shared pulsing
 * Skeleton blocks, mirroring the real author/body/action layout). */
function PostDetailSkeleton() {
  return (
    <View style={styles.screen}>
      <View style={styles.skeletonWrap}>
        <View style={styles.skeletonAuthorRow}>
          <Skeleton width={46} height={46} radius={23} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="45%" height={12} />
            <Skeleton width="65%" height={10} />
          </View>
        </View>
        <Skeleton width="85%" height={24} radius={8} />
        <Skeleton width="100%" height={14} />
        <Skeleton width="92%" height={14} />
        <Skeleton width="55%" height={14} />
        <View style={styles.skeletonActionRow}>
          <Skeleton width={26} height={26} radius={13} />
          <Skeleton width={26} height={26} radius={13} />
          <Skeleton width={26} height={26} radius={13} />
          <View style={{ flex: 1 }} />
          <Skeleton width={26} height={26} radius={13} />
        </View>
        <Text style={styles.skeletonLoadingText}>Loading confession…</Text>
      </View>
    </View>
  );
}

function PostDetailBody({
  post,
  claims,
  myClaim,
  id,
}: {
  post: PostDetailPost;
  claims: ClaimView[];
  myClaim: ClaimView | null;
  id: string;
}) {
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const { width: windowWidth } = useWindowDimensions();
  const hasMedia = !!post.mediaUrl && !!post.mediaType;
  const toggles = usePostToggles(post);
  // Optimistic follow state is an override tied to the server snapshot it
  // was made against; a refetch with new server values wins automatically.
  const [followOverride, setFollowOverride] = useState<{
    postId: string;
    baseFollowing: boolean;
    baseFollowerCount: number;
    following: boolean;
    followerCount: number;
  } | null>(null);
  const overrideApplies =
    followOverride?.postId === post.id &&
    followOverride.baseFollowing === post.authorFollowedByMe &&
    followOverride.baseFollowerCount === post.authorFollowerCount;
  const following = overrideApplies
    ? followOverride.following
    : post.authorFollowedByMe;
  const followerCount = overrideApplies
    ? followOverride.followerCount
    : post.authorFollowerCount;
  const setFollowState = (nextFollowing: boolean, nextCount: number) =>
    setFollowOverride({
      postId: post.id,
      baseFollowing: post.authorFollowedByMe,
      baseFollowerCount: post.authorFollowerCount,
      following: nextFollowing,
      followerCount: nextCount,
    });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["post", id] });
    queryClient.invalidateQueries({ queryKey: ["my"] });
    queryClient.invalidateQueries({ queryKey: ["feed"] });
    queryClient.invalidateQueries({ queryKey: ["explore"] });
  };

  const claim = useMutation({
    mutationFn: () =>
      apiFetch(`/api/posts/${id}/claims`, {
        method: "POST",
        body: JSON.stringify({ note }),
      }),
    onSuccess: () => {
      setNote("");
      invalidate();
    },
    onError: (e) => setError((e as Error).message),
  });

  const respond = useMutation({
    mutationFn: (args: { claimId: string; status: "accepted" | "declined" }) =>
      apiFetch(`/api/claims/${args.claimId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: args.status }),
      }),
    onSuccess: invalidate,
    onError: (e) => setError((e as Error).message),
  });

  const remove = useMutation({
    mutationFn: () => apiFetch(`/api/posts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidate();
      router.back();
    },
    onError: (e) => setError((e as Error).message),
  });

  const report = useMutation({
    mutationFn: () =>
      apiFetch("/api/reports", {
        method: "POST",
        body: JSON.stringify({ postId: id, reason: "identifying_info" }),
      }),
    // Toast, not Alert.alert — Alert is a no-op on web, so the report
    // used to succeed silently there.
    onSuccess: () => showToast("Reported — a moderator will take a look."),
    onError: (e) => setError((e as Error).message),
  });

  const block = useMutation({
    mutationFn: () =>
      apiFetch("/api/blocks", {
        method: "POST",
        body: JSON.stringify({ postId: id }),
      }),
    onSuccess: () => {
      invalidate();
      router.back();
    },
    onError: (e) => setError((e as Error).message),
  });

  const follow = useMutation({
    mutationFn: () =>
      apiFetch<{ following: boolean; followerCount: number }>(
        `/api/profiles/${encodeURIComponent(post.authorAlias)}/follow`,
        { method: "POST" },
      ),
    // Optimistic: flip label + count the moment it's tapped.
    onMutate: () => {
      const prev = { following, followerCount };
      setFollowState(!following, followerCount + (following ? -1 : 1));
      return prev;
    },
    onSuccess: (data) => {
      setFollowState(data.following, data.followerCount);
      queryClient.invalidateQueries({ queryKey: ["my"] });
    },
    onError: (e, _vars, prev) => {
      if (prev) {
        setFollowState(prev.following, prev.followerCount);
      }
      setError((e as Error).message);
    },
  });

  function onClaim() {
    setError(null);
    if (note.trim().length < 1)
      return setError("Write a short note about yourself first.");
    const problem = safetyProblem(note);
    if (problem) return setError(problem);
    claim.mutate();
  }

  return (
    <>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: 20, gap: 14 }}
    >
      {/* Author row */}
      <View style={styles.authorRow}>
        <AliasAvatar alias={post.authorAlias} imageUrl={post.authorAvatarUrl} size={46} ring />
        <Pressable
          style={{ flex: 1 }}
          onPress={() =>
            router.push(
              `/connections/${encodeURIComponent(post.authorAlias)}?tab=followers`,
            )
          }
        >
          <Text style={styles.authorAlias}>{post.authorAlias}</Text>
          <Text style={styles.meta}>
            {followerCount} follower{followerCount === 1 ? "" : "s"} ·{" "}
            {timeAgo(post.createdAt)} · {post.category}
          </Text>
          {post.authorBio ? (
            <Text style={styles.authorBio} numberOfLines={2}>
              {post.authorBio}
            </Text>
          ) : null}
        </Pressable>
        {!post.isMine && (
          <Pressable
            onPress={() => follow.mutate()}
            style={styles.followBtnWrap}
          >
            {following ? (
              <View style={styles.followingBtn}>
                <Text style={styles.followingText}>Following</Text>
              </View>
            ) : (
              <GradientView colors={theme.gradient} style={styles.followBtn}>
                <Text style={styles.followText}>Follow</Text>
              </GradientView>
            )}
          </Pressable>
        )}
      </View>

      {/* Media posts follow the IG order: media → actions → caption.
          Text-only posts keep the original text → actions order. */}
      {hasMedia &&
        (post.mediaType === "image" ? (
          <PostMediaImage
            uri={post.mediaUrl as string}
            width={windowWidth}
            bleed={20}
          />
        ) : (
          <DetailVideo
            uri={post.mediaUrl as string}
            width={windowWidth}
            bleed={20}
          />
        ))}

      {!hasMedia && (
        <>
          <Text style={styles.label}>{post.targetLabel}</Text>
          <Text style={styles.context}>{post.context}</Text>
        </>
      )}

      {/* Action bar */}
      <View style={styles.actionRow}>
        <Pressable
          style={styles.actionBtn}
          onPress={toggles.toggleHeart}
          hitSlop={8}
        >
          <Glyph
            name="heart"
            size={26}
            filled={toggles.hearted}
            color={toggles.hearted ? theme.primary : theme.text}
          />
          <Text style={styles.actionCount}>{toggles.heartCount}</Text>
        </Pressable>
        <View style={styles.actionBtn}>
          <Glyph name="comment" size={21} />
          <Text style={styles.actionCount}>{post.commentCount}</Text>
        </View>
        <ShareActions post={post} size={22} />
        <Text style={styles.meta}>
          {post.claimCount} claim{post.claimCount === 1 ? "" : "s"} · status:{" "}
          {post.status}
        </Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={toggles.toggleBookmark} hitSlop={8}>
          <BookmarkGlyph
            active={toggles.bookmarked}
            size={24}
            notchColor={theme.bg}
          />
        </Pressable>
      </View>

      {/* Caption for media posts */}
      {hasMedia && (
        <>
          <Text style={styles.label}>{post.targetLabel}</Text>
          <Text style={styles.context}>{post.context}</Text>
        </>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      {post.isMine ? (
        <>
          <Text style={styles.heading}>Claims on your confession</Text>
          {claims.length === 0 ? (
            <Text style={styles.muted}>No claims yet — hang tight.</Text>
          ) : (
            claims.map((c) => (
              <View key={c.id} style={styles.claimRow}>
                <Text style={styles.claimTitle}>{c.claimantAlias}</Text>
                <Text style={styles.claimNote}>“{c.note}”</Text>
                {c.status === "pending" ? (
                  <View style={styles.rowBtns}>
                    <Pressable
                      style={[
                        styles.acceptBtn,
                        respond.isPending && styles.disabled,
                      ]}
                      disabled={respond.isPending}
                      onPress={() =>
                        respond.mutate({ claimId: c.id, status: "accepted" })
                      }
                    >
                      <Text style={styles.btnText}>Accept & chat</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.declineBtn,
                        respond.isPending && styles.disabled,
                      ]}
                      disabled={respond.isPending}
                      onPress={() =>
                        respond.mutate({ claimId: c.id, status: "declined" })
                      }
                    >
                      <Text style={styles.declineText}>Decline</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.muted}>Status: {c.status}</Text>
                )}
                {c.status === "accepted" && (
                  <Pressable onPress={() => router.push(`/chat/${c.id}`)}>
                    <Text style={styles.openChat}>Open chat →</Text>
                  </Pressable>
                )}
              </View>
            ))
          )}
          <Pressable
            style={[styles.dangerBtn, remove.isPending && styles.disabled]}
            onPress={() => setConfirmDeletePost(true)}
            disabled={remove.isPending}
          >
            <Text style={styles.dangerText}>
              {remove.isPending ? "Deleting…" : "Delete my confession"}
            </Text>
          </Pressable>
        </>
      ) : myClaim ? (
        <View style={styles.claimRow}>
          <Text style={styles.claimTitle}>Your claim: {myClaim.status}</Text>
          <Text style={styles.claimNote}>“{myClaim.note}”</Text>
          {myClaim.status === "accepted" && (
            <Pressable onPress={() => router.push(`/chat/${myClaim.id}`)}>
              <Text style={styles.openChat}>Open chat →</Text>
            </Pressable>
          )}
        </View>
      ) : post.status === "open" ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Think this might be about you?</Text>
          <Text style={styles.muted}>
            Claim it by describing only yourself (e.g. “I&apos;m the one with the
            blue backpack”). Never share contact details or location.
          </Text>
          <TextInput
            style={styles.input}
            placeholder="A note about yourself…"
            placeholderTextColor={theme.muted}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={300}
          />
          <Pressable
            style={[styles.button, claim.isPending && styles.disabled]}
            onPress={onClaim}
            disabled={claim.isPending}
          >
            <Text style={styles.buttonText}>
              {claim.isPending ? "Claiming…" : "This might be me"}
            </Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.muted}>
          This confession is no longer open for claims.
        </Text>
      )}

      <CommentsSection postId={id} isPostMine={post.isMine} />

      {!post.isMine && (
        <View style={styles.rowBtns}>
          <Pressable style={styles.ghostBtn} onPress={() => report.mutate()}>
            <Text style={styles.ghostText}>Report</Text>
          </Pressable>
          <Pressable style={styles.ghostBtn} onPress={() => block.mutate()}>
            <Text style={styles.ghostText}>Block author</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>

    {/* Delete confirmation (shared Modal — Alert.alert is a no-op on web) */}
    <ConfirmDeleteModal
      visible={confirmDeletePost}
      title="Delete confession?"
      message="This removes the post, its claims and chats. This can't be undone."
      pending={remove.isPending}
      onCancel={() => setConfirmDeletePost(false)}
      onConfirm={() => remove.mutate()}
    />
    <Toast toast={toast} />
    </>
  );
}

function CommentsSection({
  postId,
  isPostMine,
}: {
  postId: string;
  isPostMine: boolean;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [commentToDelete, setCommentToDelete] = useState<CommentView | null>(
    null,
  );

  const query = useQuery({
    queryKey: ["comments", postId],
    queryFn: () =>
      apiFetch<{ viewerIsPostAuthor: boolean; comments: CommentView[] }>(
        `/api/posts/${postId}/comments`,
      ),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["comments", postId] });
    queryClient.invalidateQueries({ queryKey: ["post", postId] });
    queryClient.invalidateQueries({ queryKey: ["feed"] });
    queryClient.invalidateQueries({ queryKey: ["explore"] });
  };

  const add = useMutation({
    mutationFn: () =>
      apiFetch(`/api/posts/${postId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: draft.trim() }),
      }),
    onSuccess: () => {
      setDraft("");
      invalidate();
    },
    onError: (e) => setError((e as Error).message),
  });

  const removeComment = useMutation({
    mutationFn: (commentId: string) =>
      apiFetch(`/api/comments/${commentId}`, { method: "DELETE" }),
    onSuccess: () => {
      setCommentToDelete(null);
      invalidate();
    },
    onError: (e) => setError((e as Error).message),
  });

  function onAdd() {
    setError(null);
    if (draft.trim().length < 1) return;
    const problem = safetyProblem(draft);
    if (problem) return setError(problem);
    add.mutate();
  }

  const comments = query.data?.comments ?? [];

  return (
    <View style={styles.commentsWrap}>
      <Text style={styles.heading}>
        Comments{comments.length ? ` · ${comments.length}` : ""}
      </Text>
      {query.isPending ? (
        <Text style={styles.muted}>Loading comments…</Text>
      ) : comments.length === 0 ? (
        <Text style={styles.muted}>
          No comments yet — say something kind.
        </Text>
      ) : (
        comments.map((c) => (
          <View key={c.id} style={styles.commentRow}>
            <AliasAvatar alias={c.authorAlias} imageUrl={c.authorAvatarUrl} size={30} />
            <View style={{ flex: 1 }}>
              <Text style={styles.commentMeta}>
                <Text style={styles.commentAlias}>{c.authorAlias}</Text>
                {"  "}
                {timeAgo(c.createdAt)}
              </Text>
              <Text style={styles.commentBody}>{c.body}</Text>
            </View>
            {(c.isMine || isPostMine) && (
              <Pressable
                hitSlop={8}
                onPress={() => setCommentToDelete(c)}
                accessibilityLabel="Delete comment"
              >
                <Glyph name="close" size={14} color={theme.muted} />
              </Pressable>
            )}
          </View>
        ))
      )}

      <View style={styles.commentInputRow}>
        <TextInput
          style={styles.commentInput}
          placeholder="Add a comment…"
          placeholderTextColor={theme.muted}
          value={draft}
          onChangeText={setDraft}
          maxLength={300}
          multiline
        />
        <Pressable
          style={[
            styles.commentPostBtn,
            (add.isPending || draft.trim().length < 1) && styles.disabled,
          ]}
          onPress={onAdd}
          disabled={add.isPending || draft.trim().length < 1}
        >
          <Text style={styles.commentPostText}>
            {add.isPending ? "…" : "Post"}
          </Text>
        </Pressable>
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.muted}>
        Comments are public under your alias and safety-screened — no
        contact details or locations.
      </Text>

      {/* Delete confirmation (shared Modal — Alert.alert is a no-op on web) */}
      <ConfirmDeleteModal
        visible={commentToDelete !== null}
        title="Delete comment?"
        message={
          commentToDelete && isPostMine && !commentToDelete.isMine
            ? "As the post's author you can remove this comment."
            : "This removes your comment."
        }
        pending={removeComment.isPending}
        onCancel={() => setCommentToDelete(null)}
        onConfirm={() =>
          commentToDelete && removeComment.mutate(commentToDelete.id)
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  skeletonWrap: { padding: 20, gap: 16 },
  skeletonAuthorRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  skeletonActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    borderTopColor: theme.border,
    borderBottomColor: theme.border,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 12,
  },
  skeletonLoadingText: { color: theme.muted, fontSize: 13 },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  authorAlias: { color: theme.text, fontWeight: "800", fontSize: 15 },
  label: { fontSize: 23, fontWeight: "800", color: theme.text, lineHeight: 30 },
  context: { fontSize: 16, lineHeight: 24, color: theme.text },
  meta: { color: theme.muted, fontSize: 13 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopColor: theme.border,
    borderBottomColor: theme.border,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 10,
  },
  actionBtn: { flexDirection: "row", alignItems: "center", gap: 5 },
  actionCount: { color: theme.text, fontWeight: "700", fontSize: 14 },
  followBtnWrap: { borderRadius: 999 },
  followBtn: {
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
    alignItems: "center",
  },
  followText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  followingBtn: {
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: theme.surface,
  },
  followingText: { color: theme.text, fontWeight: "700", fontSize: 13 },
  heading: { fontSize: 16, fontWeight: "800", color: theme.text },
  muted: { color: theme.muted, lineHeight: 20 },
  error: { color: theme.error },
  card: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  input: {
    backgroundColor: theme.bg,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: theme.text,
    minHeight: 70,
    textAlignVertical: "top",
  },
  button: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: "center",
  },
  disabled: { opacity: 0.6 },
  buttonText: { color: "#fff", fontWeight: "700" },
  claimRow: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  claimTitle: { fontWeight: "700", color: theme.text },
  claimNote: { color: theme.text, fontStyle: "italic" },
  rowBtns: { flexDirection: "row", gap: 8, marginTop: 4, flexWrap: "wrap" },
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
  dangerBtn: {
    borderColor: theme.error,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: "center",
  },
  dangerText: { color: theme.error, fontWeight: "700" },
  ghostBtn: {
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: theme.surface,
  },
  ghostText: { color: theme.muted, fontWeight: "600", fontSize: 13 },
  authorBio: { color: theme.text, fontSize: 13, marginTop: 2 },
  commentsWrap: { gap: 10, marginTop: 4 },
  commentRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  commentMeta: { color: theme.muted, fontSize: 12 },
  commentAlias: { color: theme.text, fontWeight: "700", fontSize: 13 },
  commentBody: { color: theme.text, fontSize: 14, lineHeight: 20 },
  commentInputRow: { flexDirection: "row", gap: 8, alignItems: "flex-end" },
  commentInput: {
    flex: 1,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: theme.text,
    maxHeight: 90,
  },
  commentPostBtn: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  commentPostText: { color: "#fff", fontWeight: "700", fontSize: 13 },
});
