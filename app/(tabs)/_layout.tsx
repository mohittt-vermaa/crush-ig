import { Redirect, Tabs, router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSessionGate } from "../../lib/auth-client";
import { Glyph, LoadingView, OfflineBanner } from "../../lib/components";
import { usePalette } from "../../lib/theme-context";

export default function TabsLayout() {
  // Gate on a *verified* session: the useSession atom can be stale-null
  // right after sign-up (it was cached while logged out), and redirecting
  // on it bounced new users back to sign-in. useSessionGate makes one
  // fresh getSession() call before declaring "guest".
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const gate = useSessionGate();
  if (gate.status === "pending") return <LoadingView />;
  if (gate.status === "guest") return <Redirect href="/auth/sign-in" />;

  return (
    // paddingTop = status-bar inset: every tab screen uses a custom
    // header (headerShown: false), so the group wrapper is the one
    // consistent place that keeps all of them — and the OfflineBanner
    // above them — clear of the status bar on edge-to-edge Android.
    // (Per-screen top padding would double-count whenever the banner
    // is visible.) Insets are ~0 on web, so web layout is unchanged.
    <View
      style={{
        flex: 1,
        backgroundColor: palette.bg,
        paddingTop: insets.top,
      }}
    >
      <OfflineBanner />
      <Tabs
        screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          borderTopWidth: 1,
          // Grow the bar by the navigation-bar inset and pad the icons
          // up out of it, so the bar never sits under the Android
          // gesture / 3-button bar and content is never clipped by it.
          height: 56 + insets.bottom,
          paddingBottom: insets.bottom,
        },
        tabBarActiveTintColor: palette.text,
        tabBarInactiveTintColor: palette.muted,
        tabBarShowLabel: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color }) => (
            <Glyph name="home" size={27} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: "Explore",
          tabBarIcon: ({ color }) => (
            <Glyph name="explore" size={26} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: "Create",
          tabBarIcon: () => (
            <View style={[styles.createBox, { borderColor: palette.text }]}>
              <Glyph name="+" size={20} color={palette.text} />
            </View>
          ),
        }}
        listeners={{
          tabPress: (e) => {
            // Create is an action, not a screen: jump to the composer.
            e.preventDefault();
            router.push("/post/new");
          },
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: "Chats",
          tabBarIcon: ({ color }) => (
            <Glyph name="chats" size={24} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color }) => (
            <Glyph name="profile" size={26} color={color} />
          ),
        }}
      />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  createBox: {
    borderWidth: 2,
    borderRadius: 8,
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
});
