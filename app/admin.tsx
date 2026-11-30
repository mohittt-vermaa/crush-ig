import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { apiFetch, type AdminReportView } from "../lib/api";
import {
  ConfirmDeleteModal,
  EmptyState,
  ErrorView,
  LoadingView,
  Toast,
  useToast,
} from "../lib/components";
import { usePalette } from "../lib/theme-context";

/**
 * Moderation queue (Phase 5B) — admins only. The server gates both
 * admin API routes on ADMIN_EMAILS; this screen additionally only gets
 * linked from Settings when /api/my reports isAdmin. Each action is
 * confirmed through the shared modal and resolves the report:
 * dismiss (content stays), remove content, or ban the author
 * (suspends their account and removes the content).
 */

const FILTERS = [
  ["open", "Open"],
  ["dismissed", "Dismissed"],
  ["actioned", "Actioned"],
  ["all", "All"],
] as const;
type Filter = (typeof FILTERS)[number][0];

type Action = "dismiss" | "remove_content" | "ban_author";

const ACTION_COPY: Record<
  Action,
  { label: string; title: string; confirmLabel: string }
> = {
  dismiss: {
    label: "Dismiss",
    title: "Dismiss this report?",
    confirmLabel: "Dismiss",
  },
  remove_content: {
    label: "Remove content",
    title: "Remove the reported content?",
    confirmLabel: "Remove",
  },
  ban_author: {
    label: "Ban author",
    title: "Ban the author?",
    confirmLabel: "Ban author",
  },
};

function actionMessage(action: Action, report: AdminReportView): string {
  const target = report.targetType === "post" ? "confession" : "message";
  if (action === "dismiss") {
    return `The ${target} by ${report.targetAuthorAlias ?? "an unknown author"} stays up and this report is closed.`;
  }
  if (action === "remove_content") {
    return `The ${target} by ${report.targetAuthorAlias ?? "an unknown author"} will be permanently deleted.`;
  }
  return `${report.targetAuthorAlias ?? "The author"} will be suspended (they can sign in and see their account, but not post or message) and the ${target} will be deleted.`;
}

export default function Admin() {
  const palette = usePalette();
  const queryClient = useQueryClient();
  const { toast, showToast } = useToast();
  const [filter, setFilter] = useState<Filter>("open");
  const [pending, setPending] = useState<{
    report: AdminReportView;
    action: Action;
  } | null>(null);

  const reportsQuery = useQuery({
    queryKey: ["admin-reports", filter],
    queryFn: () =>
      apiFetch<{ reports: AdminReportView[] }>(
        `/api/admin/reports?status=${filter}`,
      ),
  });

  const act = useMutation({
    mutationFn: (input: { report: AdminReportView; action: Action }) =>
      apiFetch(`/api/admin/reports/${input.report.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: input.action }),
      }),
    onSuccess: (_data, input) => {
      setPending(null);
      queryClient.invalidateQueries({ queryKey: ["admin-reports"] });
      showToast(
        input.action === "dismiss"
          ? "Report dismissed."
          : input.action === "remove_content"
            ? "Content removed."
            : "Author banned and content removed.",
      );
    },
    onError: (e) => {
      setPending(null);
      showToast((e as Error).message);
    },
  });

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <View style={styles.chipRow}>
        {FILTERS.map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setFilter(key)}
            style={[
              styles.chip,
              {
                backgroundColor:
                  filter === key ? palette.primary : palette.card,
                borderColor: palette.border,
              },
            ]}
          >
            <Text
              style={{
                color: filter === key ? "#fff" : palette.text,
                fontWeight: "700",
                fontSize: 13,
              }}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {reportsQuery.isPending ? (
        <LoadingView label="Loading reports…" />
      ) : reportsQuery.isError ? (
        <ErrorView
          message={(reportsQuery.error as Error).message}
          onRetry={() => reportsQuery.refetch()}
        />
      ) : (
        <FlatList
          data={reportsQuery.data?.reports ?? []}
          keyExtractor={(r) => r.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <EmptyState
              glyph="check"
              title={filter === "open" ? "No open reports" : "Nothing here"}
              body={
                filter === "open"
                  ? "When someone reports a confession or message, it shows up here for review."
                  : "No reports with this status yet."
              }
            />
          }
          renderItem={({ item }) => (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: palette.card,
                  borderColor: palette.border,
                },
              ]}
            >
              <View style={styles.cardHead}>
                <Text
                  style={[styles.reason, { color: palette.error }]}
                >
                  {item.reason.replace(/_/g, " ")}
                </Text>
                <Text style={{ color: palette.muted, fontSize: 12 }}>
                  {new Date(item.createdAt).toLocaleString()}
                </Text>
              </View>
              <Text style={[styles.preview, { color: palette.text }]}>
                “{item.targetPreview}”
              </Text>
              <Text style={{ color: palette.muted, fontSize: 13 }}>
                {item.targetType === "post" ? "Confession" : "Message"} by{" "}
                {item.targetAuthorAlias ?? "unknown author"} · reported by{" "}
                {item.reporterAlias}
              </Text>
              {item.details ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  Details: {item.details}
                </Text>
              ) : null}
              {item.status !== "open" ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  Status: {item.status}
                  {item.resolvedAt
                    ? ` · resolved ${new Date(item.resolvedAt).toLocaleString()}`
                    : ""}
                </Text>
              ) : (
                <View style={styles.btnRow}>
                  {(Object.keys(ACTION_COPY) as Action[]).map((action) => (
                    <Pressable
                      key={action}
                      style={[
                        styles.actionBtn,
                        {
                          borderColor:
                            action === "dismiss"
                              ? palette.border
                              : palette.error,
                        },
                      ]}
                      onPress={() => setPending({ report: item, action })}
                    >
                      <Text
                        style={{
                          color:
                            action === "dismiss"
                              ? palette.text
                              : palette.error,
                          fontWeight: "700",
                          fontSize: 13,
                        }}
                      >
                        {ACTION_COPY[action].label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          )}
        />
      )}

      <ConfirmDeleteModal
        visible={pending !== null}
        title={pending ? ACTION_COPY[pending.action].title : ""}
        message={pending ? actionMessage(pending.action, pending.report) : ""}
        confirmLabel={
          pending ? ACTION_COPY[pending.action].confirmLabel : "Confirm"
        }
        pendingLabel="Working…"
        pending={act.isPending}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && act.mutate(pending)}
      />
      <Toast toast={toast} />
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
    flexWrap: "wrap",
  },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  list: { padding: 16, gap: 10, paddingBottom: 40 },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 7,
  },
  cardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  reason: {
    fontSize: 13,
    fontWeight: "800",
    textTransform: "capitalize",
  },
  preview: { fontSize: 14.5, lineHeight: 20 },
  btnRow: { flexDirection: "row", gap: 8, marginTop: 4, flexWrap: "wrap" },
  actionBtn: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
});
