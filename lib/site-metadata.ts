import type { Metadata } from "expo-router/server";
import { SITE_ORIGIN } from "./share";

/**
 * The generic Crush IG preview card (root URL / home feed). Routes with
 * their own card (like /c/<slug>) build theirs in their own
 * generateMetadata instead. Pure data — safe in any bundle; only ever
 * consumed by server-side generateMetadata functions.
 */
export function genericSiteMetadata(request?: { url: string }): Metadata {
  const origin = request ? new URL(request.url).origin : SITE_ORIGIN;
  const title = "Crush IG — Anonymous Confessions";
  const description =
    "Anonymous confessions on Crush IG. No names, no contact info — just your words.";
  const image = {
    url: `${origin}/og-image.png`,
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Crush IG — anonymous confessions",
  };
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${origin}/`,
      siteName: "Crush IG",
      type: "website",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}
