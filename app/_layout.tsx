import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "../lib/theme-context";

function ThemedStack() {
  const { palette, mode } = useTheme();
  return (
    <>
      {/* Per-theme icon style (light icons on the dark theme, dark on
          light) so the system icons stay legible over the app
          background in both themes. SDK 58's StatusBar has no
          backgroundColor prop — the bar is transparent under
          edge-to-edge and the screens' own bg shows through. */}
      <StatusBar style={mode === "light" ? "dark" : "light"} />
      <Stack
        screenOptions={{
          headerShown: false,
          // One consistent, subtle push transition app-wide (native
          // stack; ignored on web). Headers are native on detail
          // screens and hidden on the main ones, so nothing else
          // needs animating.
          animation: "fade_from_bottom",
          headerStyle: { backgroundColor: palette.bg },
          headerTintColor: palette.text,
          headerTitleStyle: { fontWeight: "700" },
          contentStyle: { backgroundColor: palette.bg },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth/sign-in" />
        <Stack.Screen name="auth/sign-up" />
        <Stack.Screen name="post/new" options={{ headerShown: true, title: "New confession" }} />
        <Stack.Screen name="post/[id]" options={{ headerShown: true, title: "Confession" }} />
        <Stack.Screen name="connections/[alias]" options={{ headerShown: true, title: "Connections" }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: true, title: "Chat" }} />
        <Stack.Screen name="chat/dm/[id]" options={{ headerShown: true, title: "Messages" }} />
        <Stack.Screen name="chats/requests" options={{ headerShown: true, title: "Message requests" }} />
        <Stack.Screen name="chats/new" options={{ headerShown: true, title: "New message" }} />
        <Stack.Screen name="highlight/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="activity" options={{ headerShown: true, title: "Activity" }} />
        <Stack.Screen name="reels" options={{ headerShown: false }} />
        <Stack.Screen name="story/new" options={{ headerShown: true, title: "New story" }} />
        <Stack.Screen name="story/[authorAlias]" options={{ headerShown: false }} />
        <Stack.Screen name="inbox" options={{ headerShown: true, title: "Inbox" }} />
        <Stack.Screen name="inbox/[id]" options={{ headerShown: true, title: "Confession" }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: "Settings" }} />
        <Stack.Screen name="admin" options={{ headerShown: true, title: "Moderation" }} />
        <Stack.Screen name="settings/username" options={{ headerShown: true, title: "Username" }} />
        <Stack.Screen name="settings/close-friends" options={{ headerShown: true, title: "Close friends" }} />
        <Stack.Screen name="settings/feedback" options={{ headerShown: true, title: "Feedback" }} />
        <Stack.Screen name="legal/privacy" options={{ headerShown: true, title: "Privacy Policy" }} />
        <Stack.Screen name="legal/terms" options={{ headerShown: true, title: "Terms" }} />
        <Stack.Screen name="c/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="c/reply/[token]" options={{ headerShown: true, title: "Your confession" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    // SafeAreaProvider must wrap the whole tree: without it every
    // useSafeAreaInsets() consumer (custom headers, the tab bar's own
    // bottom-inset handling, full-screen overlays) sees zero insets,
    // which on edge-to-edge Android (targetSdk 35+) leaves content
    // under the status bar and navigation bar.
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ThemedStack />
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
