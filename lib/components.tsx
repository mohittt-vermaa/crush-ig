import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ColorValue,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Polyline,
  Rect,
  Stop,
  SvgXml,
} from "react-native-svg";
import { apiFetch, type FeedPost } from "./api";
import {
  buildStorySvg,
  sharePost,
  shareToInstagramStory,
  type ShareOutcome,
} from "./share";
import {
  categoryGradients,
  gradientPairFor,
  storyGradientPair,
  theme,
} from "./theme";
import { usePalette } from "./theme-context";
import { useOnline } from "./use-online";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** "just now", "5m", "3h", "2d", or a date — Instagram-style relative time. */
export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  const wk = Math.floor(day / 7);
  if (wk < 5) return `${wk}w`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Gradient primitives — rendered with react-native-svg LinearGradient so
// gradients are perfectly smooth (the old band-interpolated version showed
// visible stripes). Same component API as before.
// ---------------------------------------------------------------------------

export function GradientView({
  colors,
  style,
  children,
  horizontal = true,
}: {
  colors: readonly string[];
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  horizontal?: boolean;
}) {
  const rawId = useId();
  const gradientId = `cg${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const stops = colors.length === 1 ? [colors[0], colors[0]] : [...colors];
  return (
    <View style={[styles.gradientBase, style]}>
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        pointerEvents="none"
      >
        <Defs>
          <LinearGradient
            id={gradientId}
            x1="0"
            y1="0"
            x2={horizontal ? "1" : "0"}
            y2={horizontal ? "0" : "1"}
          >
            {stops.map((c, i) => (
              <Stop
                key={i}
                offset={i / (stops.length - 1)}
                stopColor={c}
                stopOpacity={1}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Circular gradient ring (stories-style) around any round content. */
export function GradientRing({
  size,
  children,
  ringWidth = 3,
  colors,
}: {
  size: number;
  children: React.ReactNode;
  ringWidth?: number;
  /** Ring gradient; defaults to the theme gradient. Close-friends
   * story rings pass the green pair. */
  colors?: readonly [string, string] | [string, string];
}) {
  const outer = size + ringWidth * 2 + 5;
  return (
    <GradientView
      colors={colors ?? theme.gradient}
      style={{
        width: outer,
        height: outer,
        borderRadius: outer / 2,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          backgroundColor: theme.bg,
          borderRadius: 999,
          padding: 2.5,
        }}
      >
        {children}
      </View>
    </GradientView>
  );
}

/**
 * Round avatar for a profile. When the profile has a picture (imageUrl —
 * the user's own uploaded photo), it fills the circle; otherwise the
 * alias's initials over its deterministic gradient. The gradient stays
 * underneath the photo so a slow/failed image load never shows a hole.
 */
export function AliasAvatar({
  alias,
  size = 40,
  ring = false,
  imageUrl,
}: {
  alias: string;
  size?: number;
  ring?: boolean;
  imageUrl?: string | null;
}) {
  const initials = alias
    .replace(/#.*$/, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase();
  const avatar = (
    <GradientView
      colors={gradientPairFor(alias)}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Text
        style={{
          color: "#fff",
          fontWeight: "800",
          fontSize: Math.max(11, size * 0.36),
        }}
      >
        {initials || "?"}
      </Text>
      {imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={{
            position: "absolute",
            width: size,
            height: size,
            borderRadius: size / 2,
          }}
          resizeMode="cover"
          accessibilityLabel={`${alias}'s profile picture`}
        />
      ) : null}
    </GradientView>
  );
  return ring ? <GradientRing size={size}>{avatar}</GradientRing> : avatar;
}

// ---------------------------------------------------------------------------
// Icons — real vector icons (react-native-svg, feather-style paths).
// `filled` fills the shape (heart / bookmark / star / play active states).
// ---------------------------------------------------------------------------

export type IconName =
  | "heart"
  | "comment"
  | "share"
  | "bookmark"
  | "home"
  | "search"
  | "compass"
  | "plus"
  | "chat"
  | "user"
  | "play"
  | "close"
  | "back"
  | "check"
  | "star"
  | "volume"
  | "volumeMute"
  | "dots";

export function Icon({
  name,
  size = 24,
  color = theme.text,
  filled = false,
  strokeWidth = 2,
}: {
  name: IconName;
  size?: number;
  color?: string;
  filled?: boolean;
  strokeWidth?: number;
}) {
  const fill = filled || name === "play" || name === "dots" ? color : "none";
  const common = {
    stroke: color,
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    fill,
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "heart" && (
        <Path
          {...common}
          d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
        />
      )}
      {(name === "comment" || name === "chat") && (
        <Path
          {...common}
          d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
        />
      )}
      {name === "share" && (
        <>
          <Line {...common} x1="22" y1="2" x2="11" y2="13" />
          <Polygon {...common} points="22 2 15 22 11 13 2 9 22 2" />
        </>
      )}
      {name === "bookmark" && (
        <Path
          {...common}
          d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"
        />
      )}
      {name === "home" && (
        <>
          <Path {...common} d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <Polyline {...common} points="9 22 9 12 15 12 15 22" />
        </>
      )}
      {name === "search" && (
        <>
          <Circle {...common} cx="11" cy="11" r="8" />
          <Line {...common} x1="21" y1="21" x2="16.65" y2="16.65" />
        </>
      )}
      {name === "compass" && (
        <>
          <Circle {...common} cx="12" cy="12" r="10" />
          <Polygon
            {...common}
            points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"
          />
        </>
      )}
      {name === "plus" && (
        <>
          <Line {...common} x1="12" y1="5" x2="12" y2="19" />
          <Line {...common} x1="5" y1="12" x2="19" y2="12" />
        </>
      )}
      {name === "user" && (
        <>
          <Path
            {...common}
            d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"
          />
          <Circle {...common} cx="12" cy="7" r="4" />
        </>
      )}
      {name === "play" && <Polygon {...common} points="6 3 20 12 6 21 6 3" />}
      {name === "volume" && (
        <>
          <Polygon {...common} points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <Path
            {...common}
            d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"
          />
        </>
      )}
      {name === "volumeMute" && (
        <>
          <Polygon {...common} points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <Line {...common} x1="23" y1="9" x2="17" y2="15" />
          <Line {...common} x1="17" y1="9" x2="23" y2="15" />
        </>
      )}
      {name === "close" && (
        <>
          <Line {...common} x1="18" y1="6" x2="6" y2="18" />
          <Line {...common} x1="6" y1="6" x2="18" y2="18" />
        </>
      )}
      {name === "back" && <Polyline {...common} points="15 18 9 12 15 6" />}
      {name === "check" && <Polyline {...common} points="20 6 9 17 4 12" />}
      {name === "star" && (
        <Polygon
          {...common}
          points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
        />
      )}
      {name === "dots" && (
        <>
          <Circle cx="5" cy="12" r="1.6" fill={color} stroke="none" />
          <Circle cx="12" cy="12" r="1.6" fill={color} stroke="none" />
          <Circle cx="19" cy="12" r="1.6" fill={color} stroke="none" />
        </>
      )}
    </Svg>
  );
}

/**
 * Legacy glyph API — now backed by the SVG Icon set. A few names with no
 * vector equivalent fall back to the old styled-text rendering.
 */
const GLYPH_TO_ICON: Record<string, IconName> = {
  home: "home",
  explore: "compass",
  chats: "chat",
  profile: "user",
  heart: "heart",
  comment: "comment",
  share: "share",
  send: "share",
  play: "play",
  close: "close",
  back: "back",
  check: "check",
  spark: "star",
  dots: "dots",
  "+": "plus",
};

const GLYPH_FALLBACK: Record<string, string> = {
  claim: "✋",
};

export function Glyph({
  name,
  size = 24,
  color = theme.text,
  filled,
}: {
  name: string;
  size?: number;
  color?: ColorValue;
  filled?: boolean;
}) {
  const icon = GLYPH_TO_ICON[name];
  const iconColor = typeof color === "string" ? color : theme.text;
  if (icon) {
    return <Icon name={icon} size={size} color={iconColor} filled={filled} />;
  }
  return (
    <Text
      style={{
        fontSize: size,
        lineHeight: size * 1.05,
        color,
        textAlign: "center",
        fontWeight: "700",
      }}
    >
      {GLYPH_FALLBACK[name] ?? name}
    </Text>
  );
}

/** Bookmark icon (SVG) — outline when unsaved, solid when saved. */
export function BookmarkGlyph({
  active,
  size = 22,
  color = theme.text,
}: {
  active: boolean;
  size?: number;
  color?: string;
  /** Kept for call-site compatibility; the SVG bookmark needs no notch. */
  notchColor?: string;
}) {
  return <Icon name="bookmark" size={size} color={color} filled={active} />;
}

// ---------------------------------------------------------------------------
// Status views
// ---------------------------------------------------------------------------

/** Branded loading state: Crush IG wordmark + spinner on the theme bg. */
export function LoadingView({ label }: { label?: string }) {
  return (
    <View style={styles.center}>
      <Text style={styles.brandWordmark}>
        Crush <Text style={styles.brandAccent}>IG</Text>
      </Text>
      <ActivityIndicator color={theme.primary} size="large" />
      {label ? <Text style={styles.muted}>{label}</Text> : null}
    </View>
  );
}

export function ErrorView({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const palette = usePalette();
  const online = useOnline();
  return (
    <View style={[styles.center, { backgroundColor: palette.bg }]}>
      {online ? (
        <Text style={[styles.errorText, { color: palette.error }]}>
          {message}
        </Text>
      ) : (
        <>
          <Text
            style={[
              styles.errorText,
              { color: palette.text, fontSize: 17, fontWeight: "700" },
            ]}
          >
            No internet connection
          </Text>
          <Text style={[styles.muted, { color: palette.muted }]}>
            Check your connection and try again.
          </Text>
        </>
      )}
      {onRetry && (
        <Pressable
          style={[styles.retryBtn, { backgroundColor: palette.primary }]}
          onPress={onRetry}
        >
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      )}
    </View>
  );
}

export function EmptyView({ message }: { message: string }) {
  return (
    <View style={styles.center}>
      <Text style={styles.muted}>{message}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Skeletons — pulsing placeholder blocks that mirror the real layout while
// a list loads, so screens never flash a blank/spinner page. Palette-aware.
// ---------------------------------------------------------------------------

export function Skeleton({
  width,
  height = 12,
  radius = 6,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  // Lazy state initializer: the lint-clean way to hold one stable
  // Animated.Value per instance (no ref reads during render).
  const [pulse] = useState(() => new Animated.Value(0.5));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.5,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View
      style={[
        {
          width: width ?? "100%",
          height,
          borderRadius: radius,
          backgroundColor: palette.surfaceAlt,
          opacity: pulse,
        },
        style,
      ]}
    />
  );
}

/** Feed-card placeholder: avatar + alias lines, text lines, action row. */
export function PostCardSkeleton() {
  const palette = usePalette();
  return (
    <View
      style={[
        phase4Styles.postCard,
        { borderBottomColor: palette.border },
      ]}
    >
      <View style={phase4Styles.row}>
        <Skeleton width={36} height={36} radius={18} />
        <View style={{ flex: 1, gap: 6 }}>
          <Skeleton width="38%" height={12} />
          <Skeleton width="22%" height={10} />
        </View>
      </View>
      <Skeleton width="70%" height={20} radius={8} />
      <Skeleton width="100%" height={13} />
      <Skeleton width="88%" height={13} />
      <Skeleton width="45%" height={13} />
      <View style={phase4Styles.actionRow}>
        <Skeleton width={44} height={22} radius={11} />
        <Skeleton width={44} height={22} radius={11} />
        <Skeleton width={26} height={22} radius={11} />
        <View style={{ flex: 1 }} />
        <Skeleton width={22} height={22} radius={6} />
      </View>
    </View>
  );
}

/** List-row placeholder (chats, activity): round avatar + two text lines. */
export function RowSkeleton() {
  return (
    <View style={phase4Styles.rowSkeleton}>
      <Skeleton width={48} height={48} radius={24} />
      <View style={{ flex: 1, gap: 7 }}>
        <Skeleton width="45%" height={13} />
        <Skeleton width="75%" height={11} />
      </View>
      <Skeleton width={30} height={10} />
    </View>
  );
}

/** 3-column square-tile grid placeholder (Explore, Profile grids). */
export function GridSkeleton({ count = 12 }: { count?: number }) {
  const { width } = useWindowDimensions();
  const tile = Math.floor(width / 3);
  return (
    <View style={phase4Styles.grid}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={{ width: tile, height: tile, padding: 1 }}>
          <Skeleton height={tile - 2} radius={2} />
        </View>
      ))}
    </View>
  );
}

/** Profile placeholder: avatar + stats header, bio lines, posts grid. */
export function ProfileSkeleton() {
  const palette = usePalette();
  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <View style={phase4Styles.profileHeader}>
        <Skeleton width={84} height={84} radius={42} />
        <View style={phase4Styles.profileStats}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ alignItems: "center", gap: 6 }}>
              <Skeleton width={30} height={17} />
              <Skeleton width={44} height={11} />
            </View>
          ))}
        </View>
      </View>
      <View style={{ paddingHorizontal: 20, gap: 8 }}>
        <Skeleton width="40%" height={16} />
        <Skeleton width="65%" height={12} />
      </View>
      <View style={{ marginTop: 18 }}>
        <GridSkeleton count={9} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// EmptyState — the one shared empty state: glyph badge, title, one-line
// body, and at most ONE action wired to a real destination. Optional
// children render between the body and the action (e.g. Inbox's link box).
// ---------------------------------------------------------------------------

export function EmptyState({
  glyph,
  title,
  body,
  actionLabel,
  onAction,
  children,
}: {
  glyph: IconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  children?: React.ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={phase4Styles.emptyWrap}>
      <View
        style={[
          phase4Styles.emptyGlyph,
          {
            backgroundColor: palette.surfaceAlt,
            borderColor: palette.border,
          },
        ]}
      >
        <Icon name={glyph} size={26} color={palette.muted} />
      </View>
      <Text style={[phase4Styles.emptyTitle, { color: palette.text }]}>
        {title}
      </Text>
      <Text style={[phase4Styles.emptyBody, { color: palette.muted }]}>
        {body}
      </Text>
      {children}
      {actionLabel && onAction ? (
        <Pressable
          style={[
            phase4Styles.emptyBtn,
            { backgroundColor: palette.primary },
          ]}
          onPress={onAction}
        >
          <Text style={phase4Styles.emptyBtnText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// ConfirmDeleteModal — the shared destructive-action confirmation (same
// Modal pattern as the inbox delete: Alert.alert is a no-op on web).
// ---------------------------------------------------------------------------

export function ConfirmDeleteModal({
  visible,
  title,
  message,
  confirmLabel = "Delete",
  pendingLabel = "Deleting…",
  cancelLabel = "Cancel",
  pending = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const palette = usePalette();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={phase4Styles.modalBackdrop}>
        <View
          style={[
            phase4Styles.modalCard,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Text style={[phase4Styles.modalTitle, { color: palette.text }]}>
            {title}
          </Text>
          <Text style={[phase4Styles.modalText, { color: palette.muted }]}>
            {message}
          </Text>
          <View style={phase4Styles.modalRow}>
            <Pressable
              style={[
                phase4Styles.modalBtn,
                { borderColor: palette.border, borderWidth: 1 },
              ]}
              onPress={onCancel}
            >
              <Text style={{ color: palette.text, fontWeight: "600" }}>
                {cancelLabel}
              </Text>
            </Pressable>
            <Pressable
              style={[
                phase4Styles.modalBtn,
                { backgroundColor: palette.error },
                pending && phase4Styles.disabled,
              ]}
              disabled={pending}
              onPress={onConfirm}
            >
              <Text style={{ color: "#fff", fontWeight: "700" }}>
                {pending ? pendingLabel : confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// OfflineBanner — slim, non-blocking bar shown while the device reports
// no connection (rendered above the tab navigator).
// ---------------------------------------------------------------------------

export function OfflineBanner() {
  const palette = usePalette();
  const online = useOnline();
  if (online) return null;
  return (
    <View
      style={[
        phase4Styles.offlineBar,
        { backgroundColor: palette.error },
      ]}
    >
      <Text style={phase4Styles.offlineText}>
        You&apos;re offline — check your connection
      </Text>
    </View>
  );
}

const phase4Styles = StyleSheet.create({
  postCard: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  rowSkeleton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  profileHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 32,
    gap: 24,
  },
  profileStats: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
  },
  emptyWrap: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 28,
    paddingVertical: 48,
  },
  emptyGlyph: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  emptyTitle: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptyBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  emptyBtn: {
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 20,
    alignItems: "center",
    marginTop: 6,
  },
  emptyBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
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
    gap: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: "800" },
  modalText: { fontSize: 14, lineHeight: 20 },
  modalRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  modalBtn: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: "center",
  },
  disabled: { opacity: 0.5 },
  offlineBar: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  offlineText: { color: "#fff", fontSize: 12.5, fontWeight: "600" },
});

// ---------------------------------------------------------------------------
// Toast — small reusable transient banner + hook. Render <Toast> inside a
// full-screen container (ShareActions renders it inside a transparent,
// touch-through Modal so it floats above the whole app).
// ---------------------------------------------------------------------------

export interface ToastData {
  id: number;
  message: string;
}

export function useToast(durationMs = 3800) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (message: string) => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ id: Date.now(), message });
      timer.current = setTimeout(() => setToast(null), durationMs);
    },
    [durationMs],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return { toast, showToast };
}

export function Toast({ toast }: { toast: ToastData | null }) {
  if (!toast) return null;
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={styles.toast}>
        <Text style={styles.toastText}>{toast.message}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Post toggles (heart / bookmark) with optimistic local state
// ---------------------------------------------------------------------------

export function usePostToggles(post: FeedPost) {
  const queryClient = useQueryClient();
  const [hearted, setHearted] = useState(post.heartedByMe);
  const [heartCount, setHeartCount] = useState(post.heartCount);
  const [bookmarked, setBookmarked] = useState(post.bookmarkedByMe);

  useEffect(() => {
    setHearted(post.heartedByMe);
    setHeartCount(post.heartCount);
    setBookmarked(post.bookmarkedByMe);
  }, [post.id, post.heartedByMe, post.heartCount, post.bookmarkedByMe]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["feed"] });
    queryClient.invalidateQueries({ queryKey: ["explore"] });
    queryClient.invalidateQueries({ queryKey: ["reels"] });
    queryClient.invalidateQueries({ queryKey: ["saved"] });
    queryClient.invalidateQueries({ queryKey: ["my"] });
    queryClient.invalidateQueries({ queryKey: ["post", post.id] });
  };

  const heartMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ active: boolean; count: number }>(
        `/api/posts/${post.id}/heart`,
        { method: "POST" },
      ),
    onError: invalidate,
    onSettled: invalidate,
  });

  const bookmarkMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ active: boolean }>(`/api/posts/${post.id}/bookmark`, {
        method: "POST",
      }),
    onError: invalidate,
    onSettled: invalidate,
  });

  function toggleHeart() {
    setHearted((prev) => !prev);
    setHeartCount((c) => c + (hearted ? -1 : 1));
    heartMutation.mutate();
  }

  function toggleBookmark() {
    setBookmarked((prev) => !prev);
    bookmarkMutation.mutate();
  }

  return { hearted, heartCount, bookmarked, toggleHeart, toggleBookmark };
}

// ---------------------------------------------------------------------------
// ShareActions — share button opening a Modal bottom sheet (always above
// cards/claims, unlike the old absolutely-positioned inline menu).
// ---------------------------------------------------------------------------

type SharePhase =
  | { name: "menu" }
  | { name: "busy"; label: string }
  | { name: "result"; message: string; storyError: boolean };

export function ShareActions({
  post,
  size = 23,
  color = theme.text,
}: {
  post: FeedPost;
  size?: number;
  color?: string;
}) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<SharePhase>({ name: "menu" });
  const [cardOpen, setCardOpen] = useState(false);
  const { toast, showToast } = useToast();
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.min(windowWidth - 48, 340);

  const close = () => {
    setOpen(false);
    setPhase({ name: "menu" });
  };

  // Every share outcome becomes visible feedback — nothing is silent:
  // OS-handled shares just close; transient successes (copied link,
  // downloaded story image) close the sheet and confirm via toast;
  // errors stay in the sheet as a persistent result the user must dismiss.
  function applyOutcome(outcome: ShareOutcome, kind: "link" | "story") {
    switch (outcome.status) {
      case "shared":
      case "cancelled":
        close();
        break;
      case "copied":
      case "downloaded":
        close();
        showToast(outcome.message);
        break;
      case "error":
        setPhase({
          name: "result",
          message: outcome.message,
          storyError: kind === "story",
        });
        break;
    }
  }

  async function onShareLink() {
    setPhase({ name: "busy", label: "Sharing link…" });
    applyOutcome(await sharePost(post), "link");
  }

  async function onShareStory() {
    setPhase({ name: "busy", label: "Preparing story image…" });
    applyOutcome(await shareToInstagramStory(post), "story");
  }

  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={8}>
        <Icon name="share" size={size} color={color} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={close}
      >
        <View style={styles.sheetRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View
            style={styles.sheet}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.sheetHandle} />
            {phase.name === "menu" && (
              <>
                <Text style={styles.sheetTitle}>Share confession</Text>
                <Pressable style={styles.sheetItem} onPress={onShareLink}>
                  <Icon name="share" size={20} color={theme.text} />
                  <Text style={styles.sheetItemText}>Share link</Text>
                </Pressable>
                <Pressable style={styles.sheetItem} onPress={onShareStory}>
                  <Icon name="star" size={20} color={theme.text} />
                  <Text style={styles.sheetItemText}>
                    Share to Instagram Story
                  </Text>
                </Pressable>
                <Pressable style={styles.sheetCancel} onPress={close}>
                  <Text style={styles.sheetCancelText}>Cancel</Text>
                </Pressable>
              </>
            )}
            {phase.name === "busy" && (
              <View style={styles.sheetBusy}>
                <ActivityIndicator color={theme.primary} size="large" />
                <Text style={styles.sheetBusyText}>{phase.label}</Text>
              </View>
            )}
            {phase.name === "result" && (
              <View style={styles.sheetResult}>
                <View style={styles.resultIconError}>
                  <Icon name="close" size={20} color={theme.error} />
                </View>
                <Text style={styles.sheetResultText}>{phase.message}</Text>
                {phase.storyError && (
                  <Pressable
                    style={styles.resultBtn}
                    onPress={() => {
                      close();
                      setCardOpen(true);
                    }}
                  >
                    <Text style={styles.resultBtnText}>
                      View story card instead
                    </Text>
                  </Pressable>
                )}
                <Pressable style={styles.sheetCancel} onPress={close}>
                  <Text style={styles.sheetCancelText}>Done</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Transient confirmations (link copied / story image saved) */}
      <Modal visible={!!toast} transparent animationType="fade">
        <View style={styles.toastModalRoot} pointerEvents="none">
          <Toast toast={toast} />
        </View>
      </Modal>

      {/* Fallback when the story PNG can't be produced: show the card
          itself so the user can screenshot / save it manually. */}
      <Modal
        visible={cardOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCardOpen(false)}
      >
        <View style={styles.cardModalRoot}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setCardOpen(false)}
          />
          <View style={styles.cardModalBox}>
            <SvgXml
              xml={buildStorySvg(post)}
              width={cardWidth}
              height={(cardWidth * 16) / 9}
            />
            <Text style={styles.cardModalCaption}>
              Screenshot this card (or long-press / right-click to save it),
              then post it to your Instagram Story.
            </Text>
            <Pressable
              style={styles.sheetCancel}
              onPress={() => setCardOpen(false)}
            >
              <Text style={styles.sheetCancelText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Post media — the author's own uploaded photo/video on a post.
// Images render full-bleed in a fixed 4:5 frame (IG-style). Videos in
// lists show a gradient poster + play badge (mounting a player per feed
// card is heavy and flaky); the actual player lives in Reels/detail.
// ---------------------------------------------------------------------------

export function PostMediaImage({
  uri,
  width,
  bleed = 0,
}: {
  uri: string;
  /** Rendered pixel width (usually the window width for full-bleed). */
  width: number;
  /** Horizontal padding of the parent to bleed across. */
  bleed?: number;
}) {
  return (
    <Image
      source={{ uri }}
      style={{
        width,
        height: (width * 5) / 4,
        marginHorizontal: -bleed,
        backgroundColor: theme.surfaceAlt,
      }}
      resizeMode="cover"
    />
  );
}

export function PostVideoPoster({
  post,
  width,
  bleed = 0,
  onPress,
}: {
  post: FeedPost;
  width: number;
  bleed?: number;
  onPress?: () => void;
}) {
  const colors = post.gradientKey
    ? storyGradientPair(post.gradientKey)
    : (categoryGradients[post.category] ?? categoryGradients.other);
  return (
    <Pressable
      onPress={onPress}
      style={{ width, marginHorizontal: -bleed }}
      accessibilityLabel="Watch video"
    >
      <GradientView
        colors={colors}
        horizontal={false}
        style={{
          width,
          height: (width * 5) / 4,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View style={styles.videoPlayBadge}>
          <Icon name="play" size={30} color="#fff" />
        </View>
        <View style={styles.videoChip}>
          <Text style={styles.videoChipText}>VIDEO</Text>
        </View>
      </GradientView>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// PostCard — Instagram-style feed card
// ---------------------------------------------------------------------------

export function PostCard({
  post,
  onPress,
}: {
  post: FeedPost;
  onPress?: () => void;
}) {
  const toggles = usePostToggles(post);
  const { width: windowWidth } = useWindowDimensions();
  const burst = useRef(new Animated.Value(0)).current;
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function runBurst() {
    burst.setValue(0);
    Animated.sequence([
      Animated.timing(burst, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(burst, {
        toValue: 0,
        duration: 450,
        delay: 250,
        useNativeDriver: true,
      }),
    ]).start();
  }

  function onBodyPress() {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      lastTap.current = 0;
      if (!toggles.hearted) toggles.toggleHeart();
      runBurst();
    } else {
      lastTap.current = now;
      tapTimer.current = setTimeout(() => onPress?.(), 300);
    }
  }

  const burstScale = burst.interpolate({
    inputRange: [0, 1],
    outputRange: [0.3, 1.15],
  });

  const burstOverlay = (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.burstHeart,
        { opacity: burst, transform: [{ scale: burstScale }] },
      ]}
    >
      <Icon name="heart" size={84} color="#fff" filled />
    </Animated.View>
  );

  const hasMedia = !!post.mediaUrl && !!post.mediaType;

  // Daily-prompt label: shown when the author attached today's prompt.
  const promptChip = post.promptText ? (
    <View style={styles.promptChip}>
      <Text style={styles.promptChipText} numberOfLines={2}>
        ✨ Today&apos;s prompt · {post.promptText}
      </Text>
    </View>
  ) : null;

  return (
    <View style={styles.card}>
      {/* Header: avatar + alias + time */}
      <View style={styles.cardHeader}>
        <AliasAvatar alias={post.authorAlias} imageUrl={post.authorAvatarUrl} size={36} />
        <View style={{ flex: 1 }}>
          <Text style={styles.aliasText} numberOfLines={1}>
            {post.authorAlias}
          </Text>
          <Text style={styles.timeText}>{timeAgo(post.createdAt)}</Text>
        </View>
      </View>

      {/* Media posts: full-bleed media between header and actions (IG
          layout); the caption text moves below the action row. */}
      {hasMedia &&
        (post.mediaType === "image" ? (
          <Pressable onPress={onBodyPress}>
            <PostMediaImage
              uri={post.mediaUrl as string}
              width={windowWidth}
              bleed={16}
            />
            {burstOverlay}
          </Pressable>
        ) : (
          <PostVideoPoster
            post={post}
            width={windowWidth}
            bleed={16}
            onPress={onPress}
          />
        ))}

      {/* Text-only body (double-tap to heart) */}
      {!hasMedia && (
        <Pressable onPress={onBodyPress} style={styles.cardBody}>
          {promptChip}
          <Text style={styles.targetLabel}>{post.targetLabel}</Text>
          <Text style={styles.contextText}>{post.context}</Text>
          {burstOverlay}
        </Pressable>
      )}

      {/* Actions */}
      <View style={styles.actionRow}>
        <Pressable
          style={styles.actionBtn}
          onPress={toggles.toggleHeart}
          hitSlop={8}
        >
          <Icon
            name="heart"
            size={25}
            filled={toggles.hearted}
            color={toggles.hearted ? theme.primary : theme.text}
          />
          <Text style={styles.actionCount}>{toggles.heartCount}</Text>
        </Pressable>

        <Pressable style={styles.actionBtn} onPress={onPress} hitSlop={8}>
          <Icon name="comment" size={23} color={theme.text} />
          <Text style={styles.actionCount}>{post.commentCount}</Text>
        </Pressable>

        <ShareActions post={post} />

        {post.isMine ? (
          <Text style={styles.mineNote}>
            Your confession · {post.claimCount} claim
            {post.claimCount === 1 ? "" : "s"}
          </Text>
        ) : post.myClaimStatus ? (
          <View style={styles.claimChip}>
            <Text style={styles.claimChipText}>
              Your claim: {post.myClaimStatus}
            </Text>
          </View>
        ) : (
          <Pressable style={styles.claimBtn} onPress={onPress} hitSlop={8}>
            <Text style={styles.claimBtnText}>This might be me</Text>
          </Pressable>
        )}

        <View style={{ flex: 1 }} />
        <Pressable onPress={toggles.toggleBookmark} hitSlop={8}>
          <BookmarkGlyph active={toggles.bookmarked} size={23} />
        </Pressable>
      </View>

      {/* Caption for media posts (text sits below the actions, IG-style) */}
      {hasMedia && (
        <Pressable onPress={onBodyPress} style={styles.cardBody}>
          {promptChip}
          <Text style={styles.targetLabel}>{post.targetLabel}</Text>
          <Text style={styles.contextText}>{post.context}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Square gradient tile used by Explore + Profile grids. */
export function PostTile({
  post,
  onPress,
}: {
  post: FeedPost;
  onPress?: () => void;
}) {
  const { width: windowWidth } = useWindowDimensions();
  // Fixed 1/3-of-screen size: a flex:1 tile stretches to the full row
  // when a grid has a single result, so pin the tile to the same width
  // it would have in a full 3-column row.
  const tileSize = Math.floor(windowWidth / 3);
  // A reel's stored gradient wins (same pair the Reels viewer uses);
  // plain confessions fall back to their category gradient.
  const colors = post.gradientKey
    ? storyGradientPair(post.gradientKey)
    : (categoryGradients[post.category] ?? categoryGradients.other);
  const heartBadge = (
    <View style={styles.tileBadge}>
      <Icon name="heart" size={11} color="#fff" filled />
      <Text style={styles.tileBadgeText}>{post.heartCount}</Text>
    </View>
  );
  const playBadge = (
    <View style={styles.tilePlayBadge}>
      <Icon name="play" size={11} color="#fff" />
    </View>
  );

  // Photo posts show the photo itself as the tile.
  if (post.mediaType === "image" && post.mediaUrl) {
    return (
      <Pressable
        onPress={onPress}
        style={{ width: tileSize, height: tileSize, padding: 1 }}
      >
        <View style={styles.tileImageWrap}>
          <Image
            source={{ uri: post.mediaUrl }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <View style={styles.tileBadgeRow}>{heartBadge}</View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={{ width: tileSize, height: tileSize, padding: 1 }}
    >
      <GradientView colors={colors} style={styles.tile}>
        <Text style={styles.tileLabel} numberOfLines={4}>
          {post.targetLabel}
        </Text>
        {(post.isReel || post.mediaType === "video") && playBadge}
        {heartBadge}
      </GradientView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gradientBase: { position: "relative", overflow: "hidden" },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: 24,
    backgroundColor: theme.bg,
  },
  brandWordmark: {
    fontSize: 30,
    fontWeight: "800",
    color: theme.text,
    letterSpacing: -0.5,
  },
  brandAccent: { color: theme.primary },
  muted: { color: theme.muted, fontSize: 15, textAlign: "center" },
  errorText: { color: theme.error, fontSize: 15, textAlign: "center" },
  retryBtn: {
    backgroundColor: theme.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  retryText: { color: "#fff", fontWeight: "600" },
  card: {
    backgroundColor: theme.bg,
    borderBottomColor: theme.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  aliasText: { color: theme.text, fontWeight: "700", fontSize: 14 },
  timeText: { color: theme.muted, fontSize: 12 },
  sheetRoot: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: theme.surfaceAlt,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 2,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.border,
    marginBottom: 10,
  },
  sheetTitle: {
    color: theme.text,
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 6,
  },
  sheetItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  sheetItemText: { color: theme.text, fontSize: 14, fontWeight: "600" },
  sheetCancel: { alignItems: "center", paddingVertical: 13, marginTop: 4 },
  sheetCancelText: { color: theme.muted, fontSize: 14, fontWeight: "700" },
  cardBody: { gap: 6, position: "relative" },
  targetLabel: {
    fontSize: 21,
    fontWeight: "800",
    color: theme.text,
    lineHeight: 27,
  },
  contextText: { fontSize: 15, color: theme.text, lineHeight: 22 },
  burstHeart: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  actionBtn: { flexDirection: "row", alignItems: "center", gap: 5 },
  actionCount: { color: theme.text, fontWeight: "700", fontSize: 14 },
  claimBtn: {
    borderColor: theme.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  claimBtnText: { color: theme.primaryDark, fontWeight: "700", fontSize: 12 },
  claimChip: {
    backgroundColor: theme.chip,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  claimChipText: {
    color: theme.muted,
    fontSize: 12,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  promptChip: {
    alignSelf: "flex-start",
    backgroundColor: theme.chip,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  promptChipText: { color: theme.primaryDark, fontSize: 12, fontWeight: "600" },
  mineNote: { color: theme.muted, fontSize: 12 },
  toastModalRoot: { flex: 1 },
  toastWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 28,
    alignItems: "center",
    zIndex: 999,
  },
  toast: {
    backgroundColor: theme.surfaceAlt,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: 480,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  toastText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 19,
  },
  sheetBusy: { alignItems: "center", gap: 12, paddingVertical: 22 },
  sheetBusyText: { color: theme.text, fontSize: 14, fontWeight: "600" },
  sheetResult: { alignItems: "center", gap: 10, paddingTop: 4 },
  resultIconError: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderColor: theme.error,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetResultText: {
    color: theme.text,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  resultBtn: {
    backgroundColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 2,
  },
  resultBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  cardModalRoot: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.82)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  cardModalBox: {
    backgroundColor: theme.surfaceAlt,
    borderRadius: 20,
    padding: 16,
    alignItems: "center",
    gap: 12,
  },
  cardModalCaption: {
    color: theme.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 340,
  },
  videoPlayBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 4,
  },
  videoChip: {
    position: "absolute",
    top: 12,
    right: 12,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  videoChipText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  tile: { flex: 1, padding: 8, justifyContent: "space-between" },
  tileImageWrap: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: theme.surfaceAlt,
    justifyContent: "flex-end",
    padding: 8,
  },
  tileBadgeRow: { alignSelf: "flex-start" },
  tileLabel: { color: "#fff", fontWeight: "800", fontSize: 12, lineHeight: 16 },
  tilePlayBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  tileBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tileBadgeText: { color: "#fff", fontSize: 11, fontWeight: "700" },
});
