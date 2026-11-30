import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import type { ReactNode } from "react";

// This file is web-only and used to configure the root HTML for every
// web page during server rendering (SDK 58 template + PWA additions).
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: ReactNode }) {
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } =
    useServerDocumentContext();

  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />

        {/*
          Disable body scrolling on web. This makes ScrollView components
          work closer to how they do on native. However, body scrolling is
          often nice to have for mobile web. If you want to enable it,
          remove this component.
        */}
        <ScrollViewStyleReset />

        {/* Checklist hardening: the page itself must never scroll
            sideways, whatever a screen renders inside the root. */}
        <style
          dangerouslySetInnerHTML={{
            __html: "html, body { overflow-x: clip; }",
          }}
        />

        {/* Social/preview meta is per-route via generateMetadata (see
            app/index.tsx and app/c/[slug].tsx) — duplicating defaults
            here would emit two og:title tags and scrapers read the
            first one, so this template intentionally carries none. */}

        {/* PWA: installable web app (manifest + iOS home-screen support). */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#0A0A0A" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="apple-mobile-web-app-status-bar-style"
          content="black-translucent"
        />
        <meta name="apple-mobile-web-app-title" content="Crush IG" />

        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
        {/* Register the (deliberately minimal) service worker for PWA
            installability + offline fallbacks. See public/sw.js. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }`,
          }}
        />
      </body>
    </html>
  );
}
