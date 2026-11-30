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
  fetchAuthConfig,
  requestPasswordResetEmail,
  resendVerificationEmail,
  signInOnly,
  signInWithGoogle,
} from "../../lib/auth-client";
import type { GenerateMetadataFunction } from "expo-router/server";
import { Toast, useToast } from "../../lib/components";
import { genericSiteMetadata } from "../../lib/site-metadata";
import { usePalette } from "../../lib/theme-context";

/** Server-only <title>/description for the web build. */
export const generateMetadata: GenerateMetadataFunction = async (request) => ({
  ...genericSiteMetadata(request),
  title: "Log in — Crush IG",
});

/**
 * Log in — Instagram-style layout in Crush IG's own theme: wordmark,
 * clean inputs, a loud gradient "Log in" button, OR divider, the
 * Google row, "Forgot password?", and the bottom "Don't have an
 * account? Sign up" bar.
 *
 * SPLIT FLOW: this screen only ever logs in. An unknown email gets
 * "No account with this email — tap Sign up below." and a wrong
 * password gets the explicit wrong-password copy; accounts are
 * created on the Sign up screen, never here.
 */
export default function SignIn() {
  const palette = usePalette();
  const { toast, showToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  // Email-verification state (Phase 5C): only ever set when the server
  // gate is on and sign-in reports the address as unverified — with the
  // gate off this stays false and nothing below renders.
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);

  // Which optional flows has the server actually configured? While
  // this is loading (or if it fails) both default to off — the honest
  // "coming soon" states.
  const configQuery = useQuery({
    queryKey: ["auth-config"],
    queryFn: fetchAuthConfig,
    staleTime: 5 * 60 * 1000,
  });
  const googleEnabled = configQuery.data?.googleEnabled === true;
  const passwordResetEnabled =
    configQuery.data?.passwordResetEnabled === true;

  const trimmedEmail = email.trim();
  const emailValid = /.+@.+\..+/.test(trimmedEmail);
  const formValid = emailValid && password.length >= 8;

  async function onResendVerification() {
    setResendBusy(true);
    setResendNote(null);
    try {
      const res = await resendVerificationEmail(trimmedEmail);
      setResendNote(
        res.ok
          ? "Verification email sent — check your inbox."
          : (res.message ?? "Could not send the email. Try again."),
      );
    } catch {
      setResendNote("Could not send the email. Try again.");
    } finally {
      setResendBusy(false);
    }
  }

  async function onSubmit() {
    setError(null);
    setNotice(null);
    setNeedsVerification(false);
    setResendNote(null);
    if (!formValid) {
      setError(
        password.length < 8 && emailValid
          ? "Password must be at least 8 characters."
          : "Enter a valid email address.",
      );
      return;
    }
    setBusy(true);
    try {
      const outcome = await signInOnly(trimmedEmail, password);
      if (outcome.status === "signed-in") {
        router.replace("/(tabs)");
        return;
      }
      if (outcome.status === "no-account") {
        setError("No account with this email — tap Sign up below.");
        return;
      }
      if (outcome.status === "wrong-password") {
        setError(
          "Wrong password for this email — use the password you first signed up with.",
        );
        return;
      }
      if (outcome.status === "email-not-verified") {
        setNeedsVerification(true);
        setError("Please verify your email first — check your inbox.");
        return;
      }
      setError(outcome.message);
    } catch {
      setError("Something went wrong. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }

  async function onGoogle() {
    if (!googleEnabled) {
      // Honest pre-activation state: the provider isn't configured on
      // the server yet, so don't start a flow that can only fail.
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

  async function onForgotPassword() {
    setError(null);
    setNotice(null);
    if (!emailValid) {
      setError("Enter your email above first, then tap Forgot password.");
      return;
    }
    if (!passwordResetEnabled) {
      // Email sending (Brevo) isn't set up yet — say so plainly
      // instead of pretending a reset link was sent.
      setNotice("Password reset needs email setup — coming soon");
      return;
    }
    setForgotBusy(true);
    try {
      const res = await requestPasswordResetEmail(trimmedEmail);
      setNotice(
        res.ok
          ? "If an account with this email exists, a reset link is on its way to your inbox."
          : (res.message ?? "Could not send the reset email. Try again."),
      );
    } catch {
      setNotice("Could not send the reset email. Try again.");
    } finally {
      setForgotBusy(false);
    }
  }

  return (
    <>
      <AuthShell
        subtitle="Log in to confess anonymously — nobody ever sees your real identity, only your alias."
        switchPrompt="Don't have an account?"
        switchLabel="Sign up"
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
            trimmedEmail.length > 0 && !emailValid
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
        {notice && (
          <Text style={[styles.notice, { color: palette.muted }]}>
            {notice}
          </Text>
        )}
        {needsVerification && (
          <View style={styles.verifyBox}>
            <Pressable
              onPress={onResendVerification}
              disabled={resendBusy}
              style={[
                styles.resendBtn,
                { borderColor: palette.border },
                resendBusy && styles.disabled,
              ]}
            >
              <Text style={{ color: palette.text, fontWeight: "700", fontSize: 13.5 }}>
                {resendBusy ? "Sending…" : "Resend verification email"}
              </Text>
            </Pressable>
            {resendNote && (
              <Text style={[styles.notice, { color: palette.muted }]}>
                {resendNote}
              </Text>
            )}
          </View>
        )}
        <AuthButton
          label="Log in"
          busyLabel="Logging in…"
          busy={busy}
          enabled={formValid}
          onPress={onSubmit}
          palette={palette}
        />
        <Pressable
          onPress={onForgotPassword}
          disabled={forgotBusy}
          style={styles.forgotWrap}
          hitSlop={6}
        >
          <Text
            style={[
              styles.forgotText,
              { color: palette.primaryDark },
              forgotBusy && styles.disabled,
            ]}
          >
            {forgotBusy ? "Sending…" : "Forgot password?"}
          </Text>
        </Pressable>
        <OrDivider palette={palette} />
        <GoogleAuthButton
          label="Log in with Google"
          busy={googleBusy}
          onPress={onGoogle}
          palette={palette}
        />
      </AuthShell>
      <Toast toast={toast} />
    </>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 13, lineHeight: 18 },
  notice: { fontSize: 13, lineHeight: 18, textAlign: "center" },
  forgotWrap: { alignItems: "center", paddingVertical: 2 },
  forgotText: { fontSize: 13.5, fontWeight: "600" },
  verifyBox: { gap: 8, alignItems: "stretch" },
  resendBtn: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: "center",
  },
  disabled: { opacity: 0.45 },
});
