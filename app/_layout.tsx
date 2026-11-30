import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ThemeProvider, useTheme } from "../lib/theme-context";

function ThemedStack() {
  const { palette, mode } = useTheme();
  return (
    <>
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
        <Stack.Screen name="chat/[id]" options={{ headerShown: true, title: "Chat" }} />
        <Stack.Screen name="activity" options={{ headerShown: true, title: "Activity" }} />
        <Stack.Screen name="reels" options={{ headerShown: false }} />
        <Stack.Screen name="story/new" options={{ headerShown: true, title: "New story" }} />
        <Stack.Screen name="story/[authorAlias]" options={{ headerShown: false }} />
        <Stack.Screen name="inbox" options={{ headerShown: true, title: "Inbox" }} />
        <Stack.Screen name="inbox/[id]" options={{ headerShown: true, title: "Confession" }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: "Settings" }} />
        <Stack.Screen name="settings/username" options={{ headerShown: true, title: "Username" }} />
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
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ThemedStack />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
