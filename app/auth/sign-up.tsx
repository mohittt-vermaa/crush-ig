import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  AuthButton,
  AuthField,
  AuthShell,
  GoogleAuthButton,
  OrDivider,
} from "../../lib/auth-ui";
import {
  authClient,
  fetchAuthConfig,
  signInWithGoogle,
  signUp,
} from "../../lib/auth-client";
import type { GenerateMetadataFunction } from "expo-router/server";
import { Toast, useToast } from "../../lib/components";
import { genericSiteMetadata } from "../../lib/site-metadata";
import { usePalette } from "../../lib/theme-context";

/** Server-only <title>/description for the web build. */
export const generateMetadata: GenerateMetadataFunction = async (request) => ({
  ...genericSiteMetadata(request),
  title: "Sign up — Crush IG",
});

/**
 * Guided sign-up — the ONLY place accounts are created (split flows).
 * Same Instagram-style layout as Log in: fields with a password
 * strength hint, the gradient primary button, OR divider, the Google
 * row, and the bottom "Already have an account? Log in" bar.
 */

/** 0–4 strength score from length + character variety. */
function passwordStrength(pw: string): { score: number; label: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  const capped = Math.min(score, 4);
  return {
    score: capped,
    label: ["Too weak", "Weak", "Fair", "Good", "Strong"][capped],
  };
}

const STRENGTH_COLORS = ["#DC2626", "#DC2626", "#D97706", "#65A30D", "#16A34A"];
export default function SignUp() {
  const palette = usePalette();
  const { toast, showToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const configQuery = useQuery({
    queryKey: ["auth-config"],
    queryFn: fetchAuthConfig,
    staleTime: 5 * 60 * 1000,
  });
  const googleEnabled = configQuery.data?.googleEnabled === true;

  async function onGoogle() {
    if (!googleEnabled) {
      showToast("Google sign-in coming soon");
      return;
    }
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } catch {
      showToast("Couldn't open Google sign-in. Try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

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

  const strength = passwordStrength(password);

  return (
    <>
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
      {password.length > 0 && (
        <View style={styles.strengthWrap}>
          <View
            style={[
              styles.strengthTrack,
              { backgroundColor: palette.surfaceAlt },
            ]}
          >
            <View
              style={[
                styles.strengthFill,
                {
                  width: `${Math.max(strength.score, 1) * 25}%`,
                  backgroundColor: STRENGTH_COLORS[strength.score],
                },
              ]}
            />
          </View>
          <Text style={[styles.strengthText, { color: palette.muted }]}>
            Password strength: {strength.label}
            {strength.score < 3
              ? " — mix upper & lower case, numbers, and symbols to strengthen it."
              : ""}
          </Text>
        </View>
      )}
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
      <OrDivider palette={palette} />
      <GoogleAuthButton
        label="Sign up with Google"
        busy={googleBusy}
        onPress={onGoogle}
        palette={palette}
      />
      <Text style={[styles.helper, { color: palette.muted }]}>
        No name needed — you get an anonymous alias automatically.
      </Text>
    </AuthShell>
    <Toast toast={toast} />
    </>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 13, lineHeight: 18 },
  strengthWrap: { gap: 6, marginTop: -6 },
  strengthTrack: {
    height: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  strengthFill: { height: "100%", borderRadius: 999 },
  strengthText: { fontSize: 12, lineHeight: 17 },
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
