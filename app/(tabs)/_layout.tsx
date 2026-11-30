import { Redirect, Tabs, router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSessionGate } from "../../lib/auth-client";
import { Glyph, LoadingView, OfflineBanner } from "../../lib/components";
import { usePalette } from "../../lib/theme-context";

export default function TabsLayout() {
  // Gate on a *verified* session: the useSession atom can be stale-null
  // right after sign-up (it was cached while logged out), and redirecting
  // on it bounced new users back to sign-in. useSessionGate makes one
  // fresh getSession() call before declaring "guest".
  const palette = usePalette();
  const gate = useSessionGate();
  if (gate.status === "pending") return <LoadingView />;
  if (gate.status === "guest") return <Redirect href="/auth/sign-in" />;

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <OfflineBanner />
      <Tabs
        screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          borderTopWidth: 1,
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
