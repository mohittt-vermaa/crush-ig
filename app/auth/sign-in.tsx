import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AuthButton, AuthField, AuthShell } from "../../lib/auth-ui";
import { signInOrSignUp } from "../../lib/auth-client";
import { usePalette } from "../../lib/theme-context";

/**
 * ONE combined form: any email + a password of 8+ characters.
 * New email → account is created on the spot (with an anonymous alias)
 * and you're in. Existing email → the password must match the one you
 * first signed up with; a wrong one gets a clear error, never access.
 */
export default function SignIn() {
  const palette = usePalette();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const trimmedEmail = email.trim();
  const formValid = /.+@.+\..+/.test(trimmedEmail) && password.length >= 8;

  async function onSubmit() {
    setError(null);
    if (!formValid) {
      setError(
        password.length < 8
          ? "Password must be at least 8 characters."
          : "Enter a valid email address.",
      );
      return;
    }
    setBusy(true);
    try {
      const outcome = await signInOrSignUp(trimmedEmail, password);
      if (outcome.status === "signed-in") {
        router.replace("/(tabs)");
        return;
      }
      if (outcome.status === "wrong-password") {
        setError(
          "Wrong password for this email — use the password you first signed up with.",
        );
        return;
      }
      setError(outcome.message);
    } catch {
      setError("Something went wrong. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      subtitle="Log in with your email — nobody ever sees your real identity, only your anonymous alias."
      switchPrompt="Prefer a guided sign-up?"
      switchLabel="Create account"
      switchHref="/auth/sign-up"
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
        autoComplete="password"
        value={password}
        onChangeText={setPassword}
        onSubmitEditing={onSubmit}
        error={
          password.length > 0 && password.length < 8
            ? "Password must be at least 8 characters."
            : null
        }
      />
      {error && (
        <Text style={[styles.error, { color: palette.error }]}>{error}</Text>
      )}
      <AuthButton
        label="Log in"
        busyLabel="Logging in…"
        busy={busy}
        enabled={formValid}
        onPress={onSubmit}
        palette={palette}
      />
      <View
        style={[styles.divider, { backgroundColor: palette.border }]}
      />
      <Text style={[styles.helper, { color: palette.muted }]}>
        First time here? Just log in — your account and anonymous alias are
        created automatically. No email verification, ever.
      </Text>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 13, lineHeight: 18 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  helper: { textAlign: "center", fontSize: 12.5, lineHeight: 18 },
});
