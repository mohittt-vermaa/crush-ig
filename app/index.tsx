import { Redirect } from "expo-router";
import type { GenerateMetadataFunction } from "expo-router/server";
import { useSessionGate } from "../lib/auth-client";
import { LoadingView } from "../lib/components";
import { genericSiteMetadata } from "../lib/site-metadata";

/**
 * Generic preview card for the site's root URL (routes with their own
 * generateMetadata, like /c/<slug>, emit per-page cards instead).
 * Runs on the server; stripped from the client bundle.
 */
export const generateMetadata: GenerateMetadataFunction = async (request) =>
  genericSiteMetadata(request);

export default function Index() {
  // useSessionGate (not a bare useSession) so a just-signed-up user whose
  // session atom is still stale is verified with a fresh getSession()
  // before we even think about redirecting to sign-in.
  const gate = useSessionGate();
  if (gate.status === "pending")
    return <LoadingView label="Opening Crush IG…" />;
  return gate.status === "authed" ? (
    <Redirect href="/(tabs)" />
  ) : (
    <Redirect href="/auth/sign-in" />
  );
}
