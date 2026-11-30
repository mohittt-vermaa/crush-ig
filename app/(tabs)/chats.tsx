import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  apiFetch,
  type ConversationSummary,
  type MyData,
  type NoteView,
} from "../../lib/api";
import {
  AliasAvatar,
  EmptyState,
  ErrorView,
  Icon,
  RowSkeleton,
  timeAgo,
} from "../../lib/components";
import { safetyProblem } from "../../lib/safety";
import { theme } from "../../lib/theme";

interface NotesData {
  mine: NoteView | null;
  notes: NoteView[];
}

interface ConversationsData {
  conversations: ConversationSummary[];
  requests: unknown[];
}

export default function Chats() {
  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["my"],
    queryFn: () => apiFetch<MyData>("/api/my"),
  });
  const notesQuery = useQuery({
    queryKey: ["notes"],
    queryFn: () => apiFetch<NotesData>("/api/notes"),
  });
  const convQuery = useQuery({
    queryKey: ["conversations"],
    queryFn: () => apiFetch<ConversationsData>("/api/conversations"),
  });

  const saveNote = useMutation({
    mutationFn: (text: string) =>
      apiFetch("/api/notes", {
        method: "POST",
        body: JSON.stringify({ text }),
      }),
    onSuccess: () => {
      setEditorOpen(false);
      setNoteError(null);
      queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (e) => setNoteError((e as Error).message),
  });
  const deleteNote = useMutation({
    mutationFn: () => apiFetch("/api/notes", { method: "DELETE" }),
    onSuccess: () => {
      setEditorOpen(false);
      setNoteError(null);
      queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (e) => setNoteError((e as Error).message),
  });

  function openEditor() {
    setNoteDraft(notesQuery.data?.mine?.text ?? "");
    setNoteError(null);
    setEditorOpen(true);
  }

  function onSaveNote() {
    const value = noteDraft.trim();
    if (!value) return setNoteError("Write a note first.");
    const problem = safetyProblem(value);
    if (problem) return setNoteError(problem);
    saveNote.mutate(value);
  }

  const refreshing =
    query.isRefetching || notesQuery.isRefetching || convQuery.isRefetching;
  function onRefresh() {
    query.refetch();
    notesQuery.refetch();
    convQuery.refetch();
  }

  if (query.isPending)
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Chats</Text>
        {[0, 1, 2, 3, 4].map((i) => (
          <RowSkeleton key={i} />
        ))}
      </View>
    );
  if (query.isError)
    return (
      <ErrorView
        message={(query.error as Error).message}
        onRetry={() => query.refetch()}
      />
    );

  const myAlias = query.data.profile.alias;
  const myAvatarUrl = query.data.profile.avatarUrl;
  const mine = notesQuery.data?.mine ?? null;
  const notes = notesQuery.data?.notes ?? [];
  const conversations = convQuery.data?.conversations ?? [];
  const requestCount = convQuery.data?.requests.length ?? 0;
  const claimChats = query.data.chats;

  return (
    <View style={styles.screen}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Chats</Text>
        <Pressable
          style={styles.newBtn}
          onPress={() => router.push("/chats/new")}
          hitSlop={8}
        >
          <Icon name="plus" size={15} color="#fff" strokeWidth={3} />
          <Text style={styles.newBtnText}>New message</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Notes row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.notesRow}
        >
          <Pressable style={styles.noteItem} onPress={openEditor}>
            {mine ? (
              <View style={styles.noteBubble}>
                <Text style={styles.noteText} numberOfLines={2}>
                  {mine.text}
                </Text>
              </View>
            ) : (
              <View style={[styles.noteBubble, styles.noteBubbleEmpty]}>
                <Text style={styles.noteHint}>Your note…</Text>
              </View>
            )}
            <View>
              <AliasAvatar alias={myAlias} imageUrl={myAvatarUrl} size={52} />
              {!mine && (
                <View style={styles.notePlus}>
                  <Icon name="plus" size={10} color="#fff" strokeWidth={3.5} />
                </View>
              )}
            </View>
            <Text style={styles.noteAlias} numberOfLines={1}>
              Your note
            </Text>
          </Pressable>

          {notes.map((n) => (
            <View key={n.id} style={styles.noteItem}>
              <View style={styles.noteBubble}>
                <Text style={styles.noteText} numberOfLines={2}>
                  {n.text}
                </Text>
              </View>
              <AliasAvatar
                alias={n.authorAlias}
                imageUrl={n.authorAvatarUrl}
                size={52}
              />
              <Text style={styles.noteAlias} numberOfLines={1}>
                {n.authorAlias.split(" #")[0]}
              </Text>
            </View>
          ))}
        </ScrollView>

        {/* Message requests */}
        {requestCount > 0 && (
          <Pressable
            style={styles.requestsRow}
            onPress={() => router.push("/chats/requests")}
          >
            <Text style={styles.requestsText}>
              Message requests
            </Text>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{requestCount}</Text>
            </View>
          </Pressable>
        )}

        {/* DM conversations */}
        {conversations.map((c) => {
          const other = c.members.find((m) => !m.isMe) ?? c.members[0];
          return (
            <Pressable
              key={c.id}
              style={styles.row}
              onPress={() => router.push(`/chat/dm/${c.id}`)}
            >
              <AliasAvatar
                alias={other?.alias ?? "?"}
                imageUrl={other?.avatarUrl}
                size={48}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTop}>
                  <Text style={styles.alias} numberOfLines={1}>
                    {c.title}
                    {c.isGroup ? ` · ${c.members.length}` : ""}
                  </Text>
                  {c.lastMessage && (
                    <Text style={styles.time}>
                      {timeAgo(c.lastMessage.createdAt)}
                    </Text>
                  )}
                </View>
                <Text
                  style={[
                    styles.last,
                    c.unreadCount > 0 && styles.lastUnread,
                  ]}
                  numberOfLines={1}
                >
                  {c.lastMessage
                    ? `${c.lastMessage.isMine ? "You: " : c.isGroup ? `${c.lastMessage.senderAlias.split(" #")[0]}: ` : ""}${c.lastMessage.text}`
                    : "Say hi — you're both anonymous here."}
                </Text>
              </View>
              {c.unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{c.unreadCount}</Text>
                </View>
              )}
            </Pressable>
          );
        })}

        {/* Claim chats (unchanged behaviour, below the DMs) */}
        <Text style={styles.sectionTitle}>Claim chats</Text>
        {claimChats.length === 0 ? (
          conversations.length === 0 ? (
            <EmptyState
              glyph="chat"
              title="No chats yet"
              body="Start a message request with the New message button, or wait for a claim — when one is accepted, the anonymous chat appears here."
              actionLabel="See confessions"
              onAction={() => router.push("/(tabs)")}
            />
          ) : (
            <Text style={styles.emptyNote}>
              When a claim is accepted — yours or one on your post — the
              anonymous chat appears here.
            </Text>
          )
        ) : (
          claimChats.map((item) => (
            <Pressable
              key={item.claimId}
              style={styles.row}
              onPress={() => router.push(`/chat/${item.claimId}`)}
            >
              <AliasAvatar alias={item.otherAlias} imageUrl={item.otherAvatarUrl} size={48} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTop}>
                  <Text style={styles.alias}>{item.otherAlias}</Text>
                  {item.lastMessageAt && (
                    <Text style={styles.time}>
                      {timeAgo(item.lastMessageAt)}
                    </Text>
                  )}
                </View>
                <Text style={styles.label}>re: {item.targetLabel}</Text>
                <Text style={styles.last} numberOfLines={1}>
                  {item.lastMessage ?? "Say hi — you're both anonymous here."}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>

      {/* Note editor */}
      <Modal
        visible={editorOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEditorOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Your note</Text>
            <Text style={styles.modalHint}>
              People who follow you can see it for 24 hours. Keep it
              about yourself — contact details are blocked.
            </Text>
            <TextInput
              style={styles.noteInput}
              value={noteDraft}
              onChangeText={setNoteDraft}
              placeholder="Share a thought…"
              placeholderTextColor={theme.muted}
              maxLength={60}
              autoFocus
            />
            <Text style={styles.counter}>{noteDraft.length}/60</Text>
            {noteError && <Text style={styles.error}>{noteError}</Text>}
            <View style={styles.modalBtns}>
              {mine && (
                <Pressable
                  style={[styles.modalBtnOutline, deleteNote.isPending && styles.disabled]}
                  onPress={() => deleteNote.mutate()}
                  disabled={deleteNote.isPending}
                >
                  <Text style={{ color: theme.error, fontWeight: "700", fontSize: 13 }}>
                    Delete
                  </Text>
                </Pressable>
              )}
              <Pressable
                style={[styles.modalBtnOutline, { flex: 1 }]}
                onPress={() => setEditorOpen(false)}
              >
                <Text style={{ color: theme.text, fontWeight: "600", textAlign: "center" }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modalBtnPrimary,
                  { flex: 1 },
                  saveNote.isPending && styles.disabled,
                ]}
                onPress={onSaveNote}
                disabled={saveNote.isPending}
              >
                <Text style={styles.modalBtnPrimaryText}>
                  {saveNote.isPending ? "Posting…" : "Post note"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
  },
  title: { fontSize: 24, fontWeight: "800", color: theme.text },
  newBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  newBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  notesRow: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, gap: 16 },
  noteItem: { alignItems: "center", gap: 5, width: 76 },
  noteBubble: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: "center",
    maxWidth: 92,
  },
  noteBubbleEmpty: { borderStyle: "dashed" },
  noteText: { color: theme.text, fontSize: 11.5, lineHeight: 15, textAlign: "center" },
  noteHint: { color: theme.muted, fontSize: 11.5, textAlign: "center" },
  notePlus: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.primary,
    borderColor: theme.bg,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  noteAlias: { fontSize: 11, color: theme.muted, maxWidth: 76 },
  requestsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  requestsText: { color: theme.text, fontWeight: "700", fontSize: 14 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: theme.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  badgeText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: theme.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginHorizontal: 16,
    marginTop: 18,
    marginBottom: 2,
  },
  emptyNote: {
    color: theme.muted,
    marginHorizontal: 16,
    marginTop: 8,
    lineHeight: 20,
    fontSize: 13,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  alias: { fontSize: 15, fontWeight: "700", color: theme.text, flex: 1 },
  time: { fontSize: 12, color: theme.muted },
  label: { fontSize: 13, color: theme.primaryDark },
  last: { fontSize: 13, color: theme.muted },
  lastUnread: { color: theme.text, fontWeight: "600" },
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
    gap: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: theme.text },
  modalHint: { fontSize: 13, color: theme.muted, lineHeight: 18 },
  noteInput: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: theme.text,
  },
  counter: { color: theme.muted, fontSize: 11, textAlign: "right" },
  error: { color: theme.error, fontSize: 13 },
  modalBtns: { flexDirection: "row", gap: 10, marginTop: 2 },
  modalBtnPrimary: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: "center",
  },
  modalBtnPrimaryText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  modalBtnOutline: {
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
  },
  disabled: { opacity: 0.5 },
});
