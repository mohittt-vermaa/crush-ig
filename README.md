# Crush IG (CrushConfess)

<p>
  <a href="https://github.com/mohittt-vermaa/crush-ig/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mohittt-vermaa/crush-ig/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Expo SDK 58" src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=111">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-green">
</p>

**Live app:** https://crushconfess.vercel.app
**Android:** download the latest APK from [Releases](https://github.com/mohittt-vermaa/crush-ig/releases) — open it on your phone, allow "install from unknown sources" if asked, and it connects to the live backend with no setup.

Anonymous, **consent-first** crush confessions. Users post a confession about a
crush using only a vague label (e.g. "the guy in my 9am bio lecture"). The person
who thinks a confession is about *them* can claim it ("This might be me"); if the
author accepts, the two get an anonymous in-app chat. Everyone is shown by a
generated alias only — real names, emails and identities are never exposed.

Safety is built into the design, not bolted on:

- **No location or contact fields anywhere** — not in the schema, not in the API.
- A server-side content filter (`lib/safety.ts`) rejects posts, claims and
  messages containing phone numbers, emails, URLs, social handles, street
  addresses, or location-seeking phrasing.
- Claims are **self-identification only** — nobody can submit information about
  another person, and no endpoint ever returns another user's details.
- Report + block on posts and users, plus rate limits on posting, claiming and
  messaging.

## Stack

- **Expo Router** (SDK 58) — one codebase for iOS / Android / web, with the API
  implemented as Expo Router server routes (`app/api/**+api.ts`).
- **PostgreSQL (Neon)** + **Drizzle ORM** — schema in `lib/db/schema.ts`,
  migrations in `drizzle/`.
- **Better Auth** — email/password only, Drizzle adapter; an anonymous alias is
  auto-created for every account on sign-up.
- **TanStack Query** for data fetching, with loading / empty / error states on
  every screen. **Zod** validation on every API route.

## Folder map

```
app/
  _layout.tsx              Root layout (TanStack Query provider + stack)
  index.tsx                Session redirect (→ tabs or sign-in)
  (tabs)/                  Feed, Chats, Mine, Profile tabs
  auth/                    sign-in.tsx, sign-up.tsx (centred card, inline errors)
  post/new.tsx             Compose a confession (live safety check)
  post/[id].tsx            Post detail — claim, accept/decline, report, block
  chat/[id].tsx            Anonymous chat for an accepted claim
  api/                     Server routes (+api.ts), all session-scoped
    auth/[...all]+api.ts   Better Auth handler
    posts+api.ts           GET feed / POST create
    posts/[id]+api.ts      GET detail / DELETE own post
    posts/[id]/claims+api.ts   POST self-claim / GET claims (author only)
    claims/[id]+api.ts     PATCH accept / decline
    claims/[id]/messages+api.ts  GET / POST chat messages (accepted claims only)
    my+api.ts              My alias, my posts, my claims, my chats
    reports+api.ts         POST a report
    blocks+api.ts          POST block a post's author
lib/
  db/schema.ts             Better Auth tables + profiles, posts, claims,
                           messages, reports, blocks (FKs, indexes, cascades)
  db/index.ts              Lazy Drizzle/pg singleton (server-only)
  db/migrate.ts            Runs ./drizzle migrations against DATABASE_URL
  db/seed.ts               Demo profiles + sample confessions (data-only users)
  auth.ts / auth-client.ts Better Auth server + client (alias on sign-up)
  safety.ts                Content safety filter (shared client + server)
  rate-limit.ts            In-memory sliding-window rate limits
  api.ts / api-helpers.ts  Client fetch helper / server session helpers
  profile.ts, theme.ts, components.tsx
drizzle/                   Generated SQL migrations (bun run db:generate)
```

## ⚠️ The one step only you (the owner) can do

The `.env` file in this project contains a **placeholder** `DATABASE_URL` — the
real database password is never written into this repo or shared in chat.

1. Open your Neon dashboard → project **CrushConfess** (Singapore) → **Connect**
   → copy the **full** connection string (use *Show password* / *Copy snippet*
   so nothing is truncated).
2. Open `.env` in this project and replace the whole `DATABASE_URL` value with
   that string.
3. Then run:

   ```bash
   bun run db:migrate   # creates all tables in Neon
   bun run db:seed      # optional: sample confessions so the feed isn't empty
   ```

Until then the app code is complete, but sign-in and the feed have no live
database to talk to.

## Run the app

```bash
bun install
bun x expo start        # then press w for web, or scan the QR code in Expo Go
```

## Development checks

```bash
bun install --frozen-lockfile
bun run check        # Expo ESLint + strict TypeScript
```

CI runs the same check on every pull request and push to `main`. Dependency
updates are proposed weekly by Dependabot; Expo SDK and React Native major
upgrades are intentionally handled as coordinated migrations.

## Useful scripts

```bash
bun run db:generate     # regenerate SQL migrations after schema changes
bun run db:migrate      # apply migrations (needs the real DATABASE_URL, above)
bun run db:seed         # seed demo confessions
bun run typecheck       # tsc --noEmit
```

## Contributing

Keep the consent-first model intact: no location/contact fields, no third-party
identification, no endpoint that exposes another user's private details, and no
weakening of `lib/safety.ts`, authentication, reporting, blocking, or rate
limits. Run `bun run check` before opening a pull request.
