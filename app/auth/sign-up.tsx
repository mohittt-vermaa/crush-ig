import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AuthButton, AuthField, AuthShell } from "../../lib/auth-ui";
import { authClient, signUp } from "../../lib/auth-client";
import { usePalette } from "../../lib/theme-context";

/**
 * Guided sign-up (same visual language as Log in). The Log in form alone
 * also creates accounts — this screen exists for people who prefer the
 * explicit path with a password confirmation.
 */
export default function SignUp() {
  const palette = usePalette();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const trimmedEmail = email.trim();
  const formValid =
    /.+@.+\..+/.test(trimmedEmail) &&
    password.length >= 8 &&
    confirm.length > 0;

  async function onSubmit() {
    setError(null);
    setNotice(null);
    if (!/.+@.+\..+/.test(trimmedEmail))
      return setError("Enter a valid email address.");
    if (password.length < 8)
      return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords don't match.");
    setBusy(true);
    try {
      // We never collect a real name: Better Auth requires a `name` field,
      // so we pass a constant. Your public identity is the generated alias.
      const { error: err } = await signUp.email({
        email: trimmedEmail,
        password,
        name: "Anonymous",
      });
      if (err) {
        if (/already exists/i.test(err.message ?? "")) {
          setError(
            "This email already has an account — go to Log in and use the password you first signed up with.",
          );
        } else {
          setError(err.message ?? "Sign up failed. Please retry.");
        }
        return;
      }
      // Sign-up sets the session cookie — verify it actually stuck before
      // entering the app, instead of bouncing silently back to sign-in.
      let sessionData: { user?: unknown } | null = null;
      for (let attempt = 0; attempt < 2 && !sessionData?.user; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 400));
        const res = await authClient.getSession().catch(() => ({ data: null }));
        sessionData = res.data;
      }
      if (sessionData?.user) {
        router.replace("/(tabs)");
      } else {
        setNotice(
          "Account created — log in with your new email and password to continue.",
        );
      }
    } catch {
      setError("Sign up failed. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      subtitle="You'll get a random anonymous alias (like “Secret Admirer #4821”). That's all anyone will ever see."
      switchPrompt="Already have an account?"
      switchLabel="Log in"
      switchHref="/auth/sign-in"
    >
      <AuthField
        label="Email"
        palette={palette}
        placeholder="you@example.com"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        error={
          trimmedEmail.length > 0 && !/.+@.+\..+/.test(trimmedEmail)
            ? "Enter a valid email address."
            : null
        }
      />
      <AuthField
        label="Password"
        palette={palette}
        placeholder="8+ characters"
        secureTextEntry
        autoComplete="new-password"
        value={password}
        onChangeText={setPassword}
        error={
          password.length > 0 && password.length < 8
            ? "Password must be at least 8 characters."
            : null
        }
      />
      <AuthField
        label="Confirm password"
        palette={palette}
        placeholder="Repeat your password"
        secureTextEntry
        autoComplete="new-password"
        value={confirm}
        onChangeText={setConfirm}
        onSubmitEditing={onSubmit}
        error={
          confirm.length > 0 && confirm !== password
            ? "Passwords don't match."
            : null
        }
      />
      {error && (
        <Text style={[styles.error, { color: palette.error }]}>{error}</Text>
      )}
      {notice && (
        <View
          style={[
            styles.noticeBox,
            {
              backgroundColor: palette.surfaceAlt,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.noticeText, { color: palette.text }]}>
            {notice}
          </Text>
          <Pressable
            style={[styles.noticeBtn, { backgroundColor: palette.primary }]}
            onPress={() => router.replace("/auth/sign-in")}
          >
            <Text style={styles.noticeBtnText}>Go to log in</Text>
          </Pressable>
        </View>
      )}
      <AuthButton
        label="Create account"
        busyLabel="Creating your alias…"
        busy={busy}
        enabled={formValid}
        onPress={onSubmit}
        palette={palette}
      />
      <Text style={[styles.helper, { color: palette.muted }]}>
        No name needed, no email verification — you get an anonymous alias
        automatically.
      </Text>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 13, lineHeight: 18 },
  noticeBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  noticeText: { fontSize: 13, lineHeight: 19 },
  noticeBtn: {
    borderRadius: 999,
    paddingVertical: 9,
    alignItems: "center",
  },
  noticeBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  helper: { textAlign: "center", fontSize: 12, lineHeight: 17 },
});
